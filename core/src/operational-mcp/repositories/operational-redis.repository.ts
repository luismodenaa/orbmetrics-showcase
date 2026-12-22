import { IOperationalRedisRepository } from "../interfaces/i-operational-redis.repository";
import { Inject, Injectable, OnModuleDestroy, Optional } from "@nestjs/common";
import Redis, { RedisOptions } from "ioredis";
import { SYNC_QUEUES } from "../../sync/sync-queue-names";
import {
  IOperationalRedisClient,
  OPERATIONAL_REDIS_CLIENT,
  OPERATIONAL_REDIS_CLIENT_FACTORY,
  OperationalRedisClientFactory,
} from "../interfaces/i-operational-redis.client";

const QUEUES = [...new Set(Object.values(SYNC_QUEUES))];
const MAX_QUEUES = 50;
const COMMANDS_PER_QUEUE = 8;
const MAX_COMMANDS_PER_PHASE = MAX_QUEUES * COMMANDS_PER_QUEUE;
const MIN_PLAUSIBLE_TIMESTAMP = Date.UTC(2000, 0, 1);
const JOB_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const SAFE_REDIS_URL = /^rediss?:\/\//i;

function isSupportedRedisUrl(value: string): boolean {
  if (!SAFE_REDIS_URL.test(value)) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === "redis:" || parsed.protocol === "rediss:") &&
      Boolean(parsed.hostname) &&
      ["", "/0"].includes(parsed.pathname) &&
      !parsed.search &&
      !parsed.hash
    );
  } catch {
    return false;
  }
}

export const OPERATIONAL_REDIS_OPTIONS: RedisOptions = {
  lazyConnect: true,
  enableReadyCheck: false,
  maxRetriesPerRequest: 0,
  retryStrategy: () => null,
  commandTimeout: 500,
  connectTimeout: 500,
  enableOfflineQueue: false,
  autoResubscribe: false,
  autoResendUnfulfilledCommands: false,
  enableAutoPipelining: false,
  disableClientInfo: true,
};

type QueueCounts = {
  waiting: number;
  prioritized: number;
  active: number;
  delayed: number;
  failed: number;
};
type QueueCandidate = { id: string | null; count: number };
type QueueRead = { queueName: string; counts: QueueCounts; candidates: QueueCandidate[] };

function parseCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function parseJobId(value: unknown): string | null {
  return typeof value === "string" && JOB_ID_PATTERN.test(value) ? value : null;
}

function parseTimestamp(value: unknown, now: Date): Date | null {
  if (typeof value !== "string" || !/^[1-9]\d{0,15}$/.test(value)) {
    return null;
  }
  const timestamp = Number(value);
  if (
    !Number.isSafeInteger(timestamp) ||
    timestamp < MIN_PLAUSIBLE_TIMESTAMP ||
    timestamp > now.getTime()
  ) {
    return null;
  }
  return new Date(timestamp);
}

function pipelineResults(
  results: Array<[Error | null, unknown]> | null,
  expected: number,
): unknown[] {
  if (!results || results.length !== expected || results.some(([error]) => error !== null)) {
    throw new Error("REDIS_COMMAND_FAILED");
  }
  return results.map(([, value]) => value);
}

function unavailable(now: Date, reason: "REDIS_NOT_CONFIGURED" | "REDIS_UNAVAILABLE") {
  return {
    observedAt: now.toISOString(),
    source: "Redis",
    status: "unavailable" as const,
    facts: [],
    hypotheses: [],
    nextSteps: [],
    data: { reason },
  };
}

@Injectable()
export class OperationalRedisRepository implements IOperationalRedisRepository, OnModuleDestroy {
  private client: IOperationalRedisClient | null;
  private readonly configured: boolean;
  private readonly redisUrl: string | null;
  private readonly injectedClient: boolean;
  private readonly clientFactory: OperationalRedisClientFactory;
  private destroyed = false;
  private connecting: Promise<void> | undefined;
  private connectingClient: IOperationalRedisClient | undefined;

  private createClient(): IOperationalRedisClient {
    if (!this.redisUrl || this.destroyed) {
      throw new Error("REDIS_UNAVAILABLE");
    }
    const client = this.clientFactory(this.redisUrl, OPERATIONAL_REDIS_OPTIONS);
    client.on?.("error", () => undefined);
    this.client = client;
    return client;
  }

  private discardOwnedClient(client: IOperationalRedisClient): void {
    if (this.injectedClient || this.client !== client) {
      return;
    }
    this.client = null;
    if (this.connectingClient === client) {
      this.connecting = undefined;
      this.connectingClient = undefined;
    }
    try {
      client.disconnect();
    } catch {
      /* sanitized by caller */
    }
  }

  private closeIfSuperseded(client: IOperationalRedisClient): void {
    if (this.injectedClient || (!this.destroyed && this.client === client)) {
      return;
    }
    try {
      client.disconnect();
    } catch {
      /* sanitized by caller */
    }
  }

  private async ready(): Promise<IOperationalRedisClient> {
    if (this.destroyed) {
      throw new Error("REDIS_UNAVAILABLE");
    }
    let client = this.client;
    const connectIsInFlight =
      client !== null && this.connectingClient === client && this.connecting !== undefined;
    if (
      client &&
      client.status !== undefined &&
      !["wait", "ready"].includes(client.status) &&
      !connectIsInFlight &&
      !this.injectedClient
    ) {
      this.discardOwnedClient(client);
      client = null;
    }
    if (!client) {
      client = this.createClient();
    }
    if (client.status === "wait" && !this.connecting) {
      const activeClient = client;
      let attempt!: Promise<void>;
      attempt = (async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const connectAttempt = Promise.resolve()
            .then(() => activeClient.connect?.())
            .then(() => undefined);
          // A connect that settles after timeout/close/replacement must not leave an orphan socket.
          connectAttempt.then(
            () => this.closeIfSuperseded(activeClient),
            () => undefined,
          );
          await Promise.race([
            connectAttempt,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("REDIS_CONNECT_TIMEOUT")), 500);
            }),
          ]);
          if (this.destroyed || this.client !== activeClient) {
            throw new Error("REDIS_UNAVAILABLE");
          }
          if (activeClient.status !== undefined && activeClient.status !== "ready") {
            throw new Error("REDIS_UNAVAILABLE");
          }
        } catch (error) {
          this.discardOwnedClient(activeClient);
          throw error;
        } finally {
          if (timer) {
            clearTimeout(timer);
          }
          if (this.connecting === attempt) {
            this.connecting = undefined;
            this.connectingClient = undefined;
          }
        }
      })();
      this.connecting = attempt;
      this.connectingClient = activeClient;
    }
    if (this.connectingClient === client && this.connecting) {
      await this.connecting;
      if (this.destroyed || (!this.injectedClient && this.client !== client)) {
        throw new Error("REDIS_UNAVAILABLE");
      }
    } else if (client.status !== undefined && client.status !== "ready") {
      if (this.injectedClient) {
        throw new Error("REDIS_UNAVAILABLE");
      }
      this.discardOwnedClient(client);
      client = this.createClient();
      if (client.status === "wait") {
        return this.ready();
      }
      if (client.status !== undefined && client.status !== "ready") {
        throw new Error("REDIS_UNAVAILABLE");
      }
    }
    return client;
  }

  constructor(
    @Optional() @Inject(OPERATIONAL_REDIS_CLIENT) client?: IOperationalRedisClient,
    @Optional()
    @Inject(OPERATIONAL_REDIS_CLIENT_FACTORY)
    clientFactory?: OperationalRedisClientFactory,
  ) {
    const redisUrl = process.env.OPERATIONAL_MCP_REDIS_URL?.trim() ?? "";
    this.configured = Boolean(client) || redisUrl.length > 0;
    this.injectedClient = Boolean(client);
    this.client = client ?? null;
    this.redisUrl = redisUrl && isSupportedRedisUrl(redisUrl) ? redisUrl : null;
    this.clientFactory =
      clientFactory ??
      ((url, options) => new Redis(url, options) as unknown as IOperationalRedisClient);
  }

  async ping(now = new Date()) {
    const observedAt = Number.isFinite(now.getTime()) ? now : new Date();
    if (!this.configured) {
      return unavailable(observedAt, "REDIS_NOT_CONFIGURED");
    }
    let activeClient: IOperationalRedisClient | undefined;
    try {
      activeClient = await this.ready();
      const result = await activeClient.ping();
      if (result !== "PONG") {
        return unavailable(observedAt, "REDIS_UNAVAILABLE");
      }
      return {
        observedAt: observedAt.toISOString(),
        source: "Redis",
        status: "healthy" as const,
        facts: ["Redis respondeu ao PING; isso comprova apenas conectividade do comando."],
        hypotheses: [],
        nextSteps: [],
        data: { check: "PING_ONLY" as const },
      };
    } catch {
      if (activeClient && !this.injectedClient) {
        this.discardOwnedClient(activeClient);
      }
      return unavailable(observedAt, "REDIS_UNAVAILABLE");
    }
  }

  async queueStates(queueName?: string, now = new Date()) {
    const observedAt = Number.isFinite(now.getTime()) ? now : new Date();
    if (
      queueName !== undefined &&
      (typeof queueName !== "string" || !QUEUES.includes(queueName as (typeof QUEUES)[number]))
    ) {
      throw new Error("Invalid operational Redis queue");
    }
    if (!this.configured) {
      return unavailable(observedAt, "REDIS_NOT_CONFIGURED");
    }
    const queues = queueName === undefined ? QUEUES.slice(0, MAX_QUEUES) : [queueName];
    if (queues.length > MAX_QUEUES) {
      return unavailable(observedAt, "REDIS_UNAVAILABLE");
    }

    let activeClient: IOperationalRedisClient | undefined;
    try {
      activeClient = await this.ready();
      const client = activeClient;
      const pipeline = client.pipeline();
      for (const name of queues) {
        const base = `bull:${name}`;
        pipeline.llen(`${base}:wait`);
        pipeline.llen(`${base}:paused`);
        pipeline.llen(`${base}:active`);
        pipeline.zcard(`${base}:delayed`);
        pipeline.zcard(`${base}:failed`);
        pipeline.zcard(`${base}:prioritized`);
        pipeline.lrange(`${base}:wait`, -1, -1);
        pipeline.lrange(`${base}:paused`, -1, -1);
      }
      if (queues.length * COMMANDS_PER_QUEUE > MAX_COMMANDS_PER_PHASE) {
        return unavailable(observedAt, "REDIS_UNAVAILABLE");
      }
      const values = pipelineResults(await pipeline.exec(), queues.length * COMMANDS_PER_QUEUE);
      const reads: QueueRead[] = queues.map((name, index) => {
        const offset = index * COMMANDS_PER_QUEUE;
        const waitCount = parseCount(values[offset]);
        const pausedCount = parseCount(values[offset + 1]);
        const active = parseCount(values[offset + 2]);
        const delayed = parseCount(values[offset + 3]);
        const failed = parseCount(values[offset + 4]);
        const prioritized = parseCount(values[offset + 5]);
        if (
          [waitCount, pausedCount, active, delayed, failed, prioritized].some(
            (value) => value === null,
          )
        ) {
          throw new Error("REDIS_INVALID_COUNT");
        }
        if (
          !Number.isSafeInteger(
            (waitCount as number) + (pausedCount as number) + (prioritized as number),
          )
        ) {
          throw new Error("REDIS_INVALID_COUNT");
        }
        const waitIds = values[offset + 6];
        const pausedIds = values[offset + 7];
        if (
          !Array.isArray(waitIds) ||
          !Array.isArray(pausedIds) ||
          waitIds.length > 1 ||
          pausedIds.length > 1
        ) {
          throw new Error("REDIS_INVALID_LIST_RESULT");
        }
        return {
          queueName: name,
          counts: {
            waiting: (waitCount as number) + (pausedCount as number) + (prioritized as number),
            prioritized: prioritized as number,
            active: active as number,
            delayed: delayed as number,
            failed: failed as number,
          },
          candidates: [
            { id: waitCount === 0 ? null : parseJobId(waitIds[0]), count: waitCount as number },
            {
              id: pausedCount === 0 ? null : parseJobId(pausedIds[0]),
              count: pausedCount as number,
            },
          ],
        };
      });

      if (this.destroyed) {
        throw new Error("REDIS_UNAVAILABLE");
      }
      const ageRequests: Array<{ queueIndex: number; candidateIndex: number; jobId: string }> = [];
      const agePipeline = client.pipeline();
      for (const [queueIndex, read] of reads.entries()) {
        for (const [candidateIndex, candidate] of read.candidates.entries()) {
          if (candidate.count > 0 && candidate.id) {
            ageRequests.push({ queueIndex, candidateIndex, jobId: candidate.id });
            agePipeline.hget(`bull:${read.queueName}:${candidate.id}`, "timestamp");
          }
        }
      }
      if (ageRequests.length > MAX_QUEUES * 2) {
        return unavailable(observedAt, "REDIS_UNAVAILABLE");
      }
      const timestamps =
        ageRequests.length === 0
          ? []
          : pipelineResults(await agePipeline.exec(), ageRequests.length);
      const candidateTimes: Array<Array<Date | null>> = reads.map((read) =>
        read.candidates.map((candidate) => (candidate.count === 0 ? null : null)),
      );
      for (const [i, request] of ageRequests.entries()) {
        candidateTimes[request.queueIndex][request.candidateIndex] = parseTimestamp(
          timestamps[i],
          observedAt,
        );
      }

      const resultQueues = reads.map((read, index) => {
        const [waitTime, pausedTime] = candidateTimes[index];
        if (read.counts.prioritized > 0) {
          return {
            queueName: read.queueName,
            ...read.counts,
            oldestWaitingAt: null,
            oldestWaitingAgeMs: null,
          };
        }
        const expectedTimestampCount = read.candidates.filter(
          (candidate) => candidate.count > 0,
        ).length;
        const readableTimestampCount = [waitTime, pausedTime].filter(
          (value) => value !== null,
        ).length;
        const oldestWaitingAt =
          expectedTimestampCount > 0 && readableTimestampCount !== expectedTimestampCount
            ? null
            : ([waitTime, pausedTime]
                .filter((value): value is Date => value !== null)
                .sort((a, b) => a.getTime() - b.getTime())[0] ?? null);
        return {
          queueName: read.queueName,
          ...read.counts,
          oldestWaitingAt: oldestWaitingAt?.toISOString() ?? null,
          oldestWaitingAgeMs: oldestWaitingAt
            ? observedAt.getTime() - oldestWaitingAt.getTime()
            : null,
        };
      });
      return {
        observedAt: observedAt.toISOString(),
        source: "Redis",
        status: "unknown" as const,
        facts: [
          "Contagens representam os estados Redis observados no instante da consulta; não provam saúde nem tendência histórica.",
        ],
        hypotheses: [],
        nextSteps: [],
        data: {
          queues: resultQueues,
          truncated: queueName === undefined && QUEUES.length > MAX_QUEUES,
          backlogTrend: { status: "unavailable" as const, reason: "NO_HISTORY" as const },
        },
      };
    } catch {
      if (activeClient && !this.injectedClient) {
        this.discardOwnedClient(activeClient);
      }
      return unavailable(observedAt, "REDIS_UNAVAILABLE");
    }
  }

  onModuleDestroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.client?.disconnect();
    this.client = null;
  }
}

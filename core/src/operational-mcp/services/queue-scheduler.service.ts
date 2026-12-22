import { IQueueSchedulerService } from "../interfaces/i-queue-scheduler.service";
import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  IOperationalRedisRepository,
  OPERATIONAL_REDIS_REPOSITORY,
} from "../interfaces/i-operational-redis.repository";
import {
  IQueueSchedulerRepository,
  QUEUE_SCHEDULER_REPOSITORY,
} from "../interfaces/i-queue-scheduler.repository";
import { safeOperationalId, safeOperationalQueue } from "../helpers/safe-output";
import { OperationalPeriod } from "../interfaces/operational-period.types";

const DAY_MS = 86_400_000;
const MAX_PERIOD_MS = 7 * DAY_MS;
const OUTPUT_LIMIT = 50;
const TECHNICAL_NAME = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+){1,15}$/;
const ERROR_TYPES = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "TimeoutError",
  "AbortError",
  "AxiosError",
  "MlApiError",
  "MlRateLimitError",
  "BadGatewayException",
  "NotFoundException",
  "UnauthorizedException",
  "ForbiddenException",
  "ConflictException",
  "InternalServerErrorException",
  "PrismaClientKnownRequestError",
  "PrismaClientUnknownRequestError",
  "WorkerExecutionInterrupted",
]);
const WORKER_STATUSES = new Set(["running", "completed", "failed", "stalled"]);
const SCHEDULER_STATUSES = new Set(["running", "completed", "failed", "skipped", "stalled"]);
const INVALID_INPUT = "Invalid operational health input";

type HealthFilter = { name?: string; period: OperationalPeriod };

function plainRecord(input: unknown): Record<string, unknown> {
  if (
    input === null ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.getPrototypeOf(input) !== Object.prototype
  ) {
    throw new Error(INVALID_INPUT);
  }
  const keys = Reflect.ownKeys(input);
  if (keys.some((key) => typeof key !== "string")) {
    throw new Error(INVALID_INPUT);
  }
  for (const key of keys as string[]) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      throw new Error(INVALID_INPUT);
    }
  }
  return input as Record<string, unknown>;
}

function isoDate(value: unknown): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    throw new Error(INVALID_INPUT);
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== value) {
    throw new Error(INVALID_INPUT);
  }
  return date;
}

function parseInput(
  input: unknown,
  nameKey: "queueName" | "schedulerName",
  now: Date,
): HealthFilter {
  const value = plainRecord(input);
  const keys = Object.keys(value);
  if (keys.some((key) => key !== nameKey && key !== "period")) {
    throw new Error(INVALID_INPUT);
  }
  if (!Number.isFinite(now.getTime())) {
    throw new Error(INVALID_INPUT);
  }

  let name: string | undefined;
  if (Object.prototype.hasOwnProperty.call(value, nameKey)) {
    const candidate = value[nameKey];
    if (
      typeof candidate !== "string" ||
      candidate.length > 128 ||
      !TECHNICAL_NAME.test(candidate)
    ) {
      throw new Error(INVALID_INPUT);
    }
    name = candidate;
  }

  let period: OperationalPeriod;
  if (Object.prototype.hasOwnProperty.call(value, "period")) {
    const periodInput = plainRecord(value.period);
    const periodKeys = Object.keys(periodInput);
    if (periodKeys.length !== 2 || !periodKeys.includes("from") || !periodKeys.includes("to")) {
      throw new Error(INVALID_INPUT);
    }
    const from = isoDate(periodInput.from);
    const to = isoDate(periodInput.to);
    if (from >= to || to > now || to.getTime() - from.getTime() > MAX_PERIOD_MS) {
      throw new Error(INVALID_INPUT);
    }
    period = { from, to };
  } else {
    period = { from: new Date(now.getTime() - DAY_MS), to: new Date(now) };
  }
  return { name, period };
}

function safeName(value: unknown): string | null {
  return typeof value === "string" && TECHNICAL_NAME.test(value) && safeOperationalId(value)
    ? value
    : null;
}

function safeDate(value: unknown): string | null {
  return value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

function safeCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function validStatus(value: unknown, statuses: Set<string>): string | null {
  return typeof value === "string" && statuses.has(value) ? value : null;
}

function baseEnvelope(now: Date, period: OperationalPeriod, sources: string[]) {
  return {
    observedAt: now.toISOString(),
    period: { from: period.from.toISOString(), to: period.to.toISOString() },
    sources,
  };
}

@Injectable()
export class QueueSchedulerService implements IQueueSchedulerService {
  constructor(
    @Inject(QUEUE_SCHEDULER_REPOSITORY) private readonly repository: IQueueSchedulerRepository,
    @Optional()
    @Inject(OPERATIONAL_REDIS_REPOSITORY)
    private readonly redis?: IOperationalRedisRepository,
  ) {}

  async queueHealth(input: unknown, now = new Date()) {
    const filter = parseInput(input, "queueName", now);
    const envelope = baseEnvelope(now, filter.period, ["WorkerJobExecution"]);
    const queueState = this.redis
      ? await this.redis.queueStates(filter.name, now).catch(() => ({
          status: "unavailable" as const,
          data: { reason: "REDIS_UNAVAILABLE" as const },
        }))
      : { status: "unavailable" as const, reason: "QUEUE_STATE_NOT_COLLECTED" as const };
    if (this.redis) {
      envelope.sources.push("Redis");
    }
    try {
      const rows = await this.repository.queueExecutions(filter.period, filter.name);
      const sampledRows = rows.slice(0, OUTPUT_LIMIT);
      const groups = new Map<
        string,
        { queueName: string; status: string; errorType?: string; sampledCount: number }
      >();
      for (const row of sampledRows) {
        const queueName = safeOperationalQueue(row.queueName) ?? "unclassified";
        const status = validStatus(row.status, WORKER_STATUSES) ?? "unknown";
        const errorType =
          status === "failed" || status === "stalled"
            ? typeof row.errorType === "string" && ERROR_TYPES.has(row.errorType)
              ? row.errorType
              : undefined
            : undefined;
        const key = `${queueName}\u0000${status}\u0000${errorType ?? ""}`;
        const group = groups.get(key) ?? {
          queueName,
          status,
          ...(errorType ? { errorType } : {}),
          sampledCount: 0,
        };
        group.sampledCount += 1;
        groups.set(key, group);
      }
      const truncated = rows.length > OUTPUT_LIMIT;
      return {
        ...envelope,
        status: "unknown" as const,
        facts: sampledRows.length
          ? [`${sampledRows.length} execuções persistidas observadas na janela.`]
          : [],
        hypotheses: [],
        nextSteps:
          queueState.status === "unavailable"
            ? [
                "Verifique a configuração privada do leitor Redis antes de medir o estado atual das filas.",
              ]
            : [
                "Compare os estados atuais com as execuções persistidas; não inferir tendência sem histórico.",
              ],
        data: {
          executionGroups: [...groups.values()].slice(0, OUTPUT_LIMIT),
          coverage: "RECENT_EXECUTIONS_SAMPLE_ONLY" as const,
          sampledExecutions: sampledRows.length,
          sampleLimit: OUTPUT_LIMIT,
          ...(truncated ? { truncated: true } : {}),
          queueState,
        },
        ...(truncated ? { truncated: true } : {}),
      };
    } catch {
      return {
        ...envelope,
        status:
          queueState.status === "unavailable" ? ("unavailable" as const) : ("degraded" as const),
        facts: [],
        hypotheses: [],
        nextSteps: [],
        data: { executionGroups: [], sampledExecutions: 0, sampleLimit: OUTPUT_LIMIT, queueState },
        reason: "DATABASE_UNAVAILABLE" as const,
      };
    }
  }

  async schedulerHealth(input: unknown, now = new Date()) {
    const filter = parseInput(input, "schedulerName", now);
    const envelope = baseEnvelope(now, filter.period, ["SchedulerExecution"]);
    try {
      const rows = await this.repository.schedulerExecutions(filter.period, filter.name);
      const sampledRows = rows.slice(0, OUTPUT_LIMIT);
      const latest = new Map<
        string,
        {
          schedulerName: string;
          status: string;
          startedAt: string;
          finishedAt: string | null;
          durationMs: number | null;
          jobsEnqueued: number | null;
        }
      >();
      for (const row of sampledRows) {
        const schedulerName = safeName(row.schedulerName) ?? "unclassified";
        const status = validStatus(row.status, SCHEDULER_STATUSES) ?? "unknown";
        const startedAt = safeDate(row.startedAt);
        if (!startedAt || latest.has(schedulerName)) {
          continue;
        }
        latest.set(schedulerName, {
          schedulerName,
          status,
          startedAt,
          finishedAt: safeDate(row.finishedAt),
          durationMs: safeCount(row.durationMs),
          jobsEnqueued: safeCount(row.jobsEnqueued),
        });
      }

      const truncated = rows.length > OUTPUT_LIMIT;
      const allWindowRowsComplete = !truncated;
      const consecutiveFailures = new Map<string, number>();
      if (allWindowRowsComplete) {
        for (const row of sampledRows) {
          const schedulerName = safeName(row.schedulerName) ?? "unclassified";
          if (validStatus(row.status, SCHEDULER_STATUSES) === "failed") {
            consecutiveFailures.set(
              schedulerName,
              (consecutiveFailures.get(schedulerName) ?? 0) + 1,
            );
          } else if (!consecutiveFailures.has(schedulerName)) {
            consecutiveFailures.set(schedulerName, 0);
          }
        }
        // Rows are newest first; count only the initial uninterrupted failed run per scheduler.
        for (const [schedulerName] of consecutiveFailures) {
          let count = 0;
          for (const row of sampledRows) {
            if ((safeName(row.schedulerName) ?? "unclassified") !== schedulerName) {
              continue;
            }
            if (validStatus(row.status, SCHEDULER_STATUSES) !== "failed") {
              break;
            }
            count += 1;
          }
          consecutiveFailures.set(schedulerName, count);
        }
      }

      return {
        ...envelope,
        status: "unknown" as const,
        facts: sampledRows.length
          ? [`${sampledRows.length} execuções persistidas observadas na janela.`]
          : [],
        hypotheses: [],
        nextSteps: latest.size
          ? ["Confirme a agenda/tolerância definida pelo scheduler antes de avaliar atraso."]
          : [],
        data: {
          schedulers: [...latest.values()].slice(0, OUTPUT_LIMIT).map((item) => ({
            ...item,
            expectedNext: "unknown" as const,
            ...(allWindowRowsComplete
              ? { observedConsecutiveFailures: consecutiveFailures.get(item.schedulerName) ?? 0 }
              : {}),
          })),
          sampledExecutions: sampledRows.length,
          sampleLimit: OUTPUT_LIMIT,
          coverage: "RECENT_EXECUTIONS_SAMPLE_ONLY" as const,
          schedule: { status: "unknown" as const, reason: "SCHEDULE_NOT_COLLECTED" as const },
          ...(truncated ? { truncated: true } : {}),
        },
        ...(truncated ? { truncated: true } : {}),
      };
    } catch {
      return {
        ...envelope,
        status: "unavailable" as const,
        facts: [],
        hypotheses: [],
        nextSteps: [],
        data: {
          schedulers: [],
          sampledExecutions: 0,
          sampleLimit: OUTPUT_LIMIT,
          schedule: { status: "unavailable" as const, reason: "DATABASE_UNAVAILABLE" as const },
        },
        reason: "DATABASE_UNAVAILABLE" as const,
      };
    }
  }
}

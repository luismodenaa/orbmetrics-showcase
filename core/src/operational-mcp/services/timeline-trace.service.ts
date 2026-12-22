import { ITimelineTraceService } from "../interfaces/i-timeline-trace.service";
import { Inject, Injectable } from "@nestjs/common";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  ITimelineTraceRepository,
  TIMELINE_TRACE_REPOSITORY,
} from "../interfaces/i-timeline-trace.repository";
import {
  safeOperationalId,
  safeOperationalQueue,
  safeOperationalVersion,
  safeOperationalState,
  safeOperationalPhase,
  safeOperationalEvent,
  safeOperationalClassification,
} from "../helpers/safe-output";
import { type TimelineCursor, type TimelineQuery } from "../interfaces/timeline-trace.types";

export const OPERATIONAL_MCP_CURSOR_KEY = "OPERATIONAL_MCP_CURSOR_KEY";

const technical = /^[A-Za-z0-9_.:-]{1,128}$/;
const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
function identifier(value: unknown): string {
  if (typeof value !== "string" || !technical.test(value)) {
    throw new Error("Invalid input");
  }
  return value;
}
function timestamp(value: unknown): Date {
  if (typeof value !== "string" || !iso.test(value)) {
    throw new Error("Invalid input");
  }
  const d = new Date(value);
  if (!Number.isFinite(d.getTime()) || d.toISOString() !== value) {
    throw new Error("Invalid input");
  }
  return d;
}
function inputObject(value: unknown, allowed: string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.getOwnPropertySymbols(value).length
  ) {
    throw new Error("Invalid input");
  }
  const obj = value as Record<string, unknown>;
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(obj))) {
    if (!allowed.includes(key) || !("value" in descriptor)) {
      throw new Error("Invalid input");
    }
  }
  return obj;
}
type Cursor = TimelineCursor & { from: string; to: string; binding: string; signature: string };
function signature(c: Omit<Cursor, "signature">, key: Buffer) {
  return createHmac("sha256", key)
    .update(JSON.stringify([c.from, c.to, c.binding, c.time, c.source, c.id]))
    .digest("hex");
}
function cursorRead(value: unknown, key: Buffer): Cursor | undefined {
  if (value === undefined) {
    return;
  }
  if (typeof value !== "string" || value.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("Invalid cursor");
  }
  try {
    const raw = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    const c = inputObject(raw, ["from", "to", "binding", "time", "source", "id", "signature"]);
    if (
      Object.keys(c).length !== 7 ||
      !["failure", "job", "sync"].includes(String(c.source)) ||
      typeof c.binding !== "string" ||
      !/^[a-f0-9]{64}$/.test(c.binding) ||
      typeof c.signature !== "string" ||
      !/^[a-f0-9]{64}$/.test(c.signature)
    ) {
      throw new Error();
    }
    timestamp(c.from);
    timestamp(c.to);
    timestamp(c.time);
    identifier(c.id);
    if (
      !timingSafeEqual(
        Buffer.from(c.signature, "hex"),
        Buffer.from(signature(c as Cursor, key), "hex"),
      )
    ) {
      throw new Error();
    }
    return c as Cursor;
  } catch {
    throw new Error("Invalid cursor");
  }
}
function prepare(
  input: unknown,
  mode: "timeline" | "trace",
  now: Date,
  key: Buffer,
): TimelineQuery {
  const x = inputObject(
    input,
    mode === "timeline"
      ? ["marketplaceAccountId", "from", "to", "limit", "cursor"]
      : ["queueName", "jobId", "from", "to", "limit", "cursor"],
  );
  const accountId = mode === "timeline" ? identifier(x.marketplaceAccountId) : undefined;
  const queueName = mode === "trace" ? identifier(x.queueName) : undefined;
  const jobId = mode === "trace" ? identifier(x.jobId) : undefined;
  const c = cursorRead(x.cursor, key),
    limit = x.limit === undefined ? 50 : x.limit;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error("Invalid input");
  }
  const to = x.to === undefined ? (c ? timestamp(c.to) : now) : timestamp(x.to);
  const from =
    x.from === undefined
      ? c
        ? timestamp(c.from)
        : new Date(to.getTime() - 86_400_000)
      : timestamp(x.from);
  if (
    !Number.isFinite(now.getTime()) ||
    to > now ||
    from >= to ||
    to.getTime() - from.getTime() > 7 * 86_400_000
  ) {
    throw new Error("Invalid input");
  }
  const binding = createHash("sha256")
    .update(
      JSON.stringify([
        mode,
        accountId ?? null,
        queueName ?? null,
        jobId ?? null,
        from.toISOString(),
        to.toISOString(),
        limit,
      ]),
    )
    .digest("hex");
  if (c && (c.binding !== binding || timestamp(c.time) < from || timestamp(c.time) >= to)) {
    throw new Error("Invalid cursor");
  }
  return { from, to, limit, accountId, queueName, jobId, cursor: c };
}

@Injectable()
export class TimelineTraceService implements ITimelineTraceService {
  constructor(
    @Inject(TIMELINE_TRACE_REPOSITORY) private readonly repository: ITimelineTraceRepository,
    @Inject(OPERATIONAL_MCP_CURSOR_KEY) private readonly cursorKey: Buffer,
  ) {
    if (!Buffer.isBuffer(cursorKey) || cursorKey.length < 32) {
      throw new Error("Operational cursor signing key is required");
    }
  }
  integrationTimeline(input: unknown, now = new Date()) {
    return this.execute(input, "timeline", now);
  }
  jobTrace(input: unknown, now = new Date()) {
    return this.execute(input, "trace", now);
  }
  private async execute(input: unknown, mode: "timeline" | "trace", now: Date) {
    const q = prepare(input, mode, now, this.cursorKey),
      period = { from: q.from.toISOString(), to: q.to.toISOString() };
    const envelope = {
      observedAt: now.toISOString(),
      period,
      sources: ["SyncEvent", "WorkerJobExecution", "OperationalSyncFailure"],
      status: "unknown",
      facts: [],
      hypotheses: [],
      nextSteps: [],
    };
    try {
      const result = await this.repository.query(q);
      const events = [
        ...result.sync.map((r) => ({
          source: "sync" as const,
          id: safeOperationalId(r.id),
          time: r.createdAt,
          queueName: safeOperationalQueue(r.queueName),
          jobId: safeOperationalId(r.jobId),
          attempt: r.attempt,
          phase: safeOperationalPhase(r.phase),
          status: safeOperationalState(r.status),
          eventType: safeOperationalEvent(r.eventType),
        })),
        ...result.jobs.map((r) => ({
          source: "job" as const,
          id: safeOperationalId(r.id),
          time: r.startedAt,
          queueName: safeOperationalQueue(r.queueName),
          jobId: safeOperationalId(r.jobId),
          attempt: r.attempt,
          phase: safeOperationalPhase(r.phase),
          status: safeOperationalState(r.status),
          durationMs: r.durationMs,
          workerInstanceId: safeOperationalId(r.workerInstanceId),
          serviceVersion: safeOperationalVersion(r.serviceVersion),
          traceId:
            typeof r.traceId === "string" && /^[a-f0-9]{32}$/.test(r.traceId) ? r.traceId : null,
        })),
        ...result.failures.map((r) => ({
          source: "failure" as const,
          id: safeOperationalId(r.id),
          time: r.lastSeenAt,
          observationKind: "MUTABLE_FAILURE_SNAPSHOT",
          stateObservedAt: now.toISOString(),
          queueName: safeOperationalQueue(r.queueName),
          jobId: safeOperationalId(r.jobId),
          attempt: r.attemptCount,
          phase: safeOperationalPhase(r.phase),
          status: safeOperationalState(r.status),
          classification: safeOperationalClassification(r.classification),
        })),
      ].sort(
        (a, b) =>
          b.time.getTime() - a.time.getTime() ||
          a.source.localeCompare(b.source) ||
          a.id.localeCompare(b.id),
      );
      const selected = events.slice(0, q.limit),
        last = selected[selected.length - 1];
      const binding = createHash("sha256")
        .update(
          JSON.stringify([
            mode,
            q.accountId ?? null,
            q.queueName ?? null,
            q.jobId ?? null,
            period.from,
            period.to,
            q.limit,
          ]),
        )
        .digest("hex");
      const position = last
        ? {
            from: period.from,
            to: period.to,
            binding,
            time: last.time.toISOString(),
            source: last.source,
            id: last.id,
          }
        : null;
      const nextCursor =
        events.length > q.limit && position
          ? Buffer.from(
              JSON.stringify({ ...position, signature: signature(position, this.cursorKey) }),
            ).toString("base64url")
          : null;
      return {
        ...envelope,
        facts: [`${selected.length} registros operacionais observados na página.`],
        data: selected,
        page: { hasMore: events.length > q.limit, nextCursor },
        limitations: [
          "Observações limitadas à janela; jobId pode ser reutilizado e conclusão não comprova checkpoint.",
          "Falhas operacionais são snapshots mutáveis ordenados por lastSeenAt; o estado atual não reconstrói transições históricas. Paginação não congela tabelas mutáveis.",
        ],
      };
    } catch {
      return {
        ...envelope,
        status: "unavailable",
        data: [],
        reason: "DATABASE_UNAVAILABLE",
        page: { hasMore: false, nextCursor: null },
      };
    }
  }
}

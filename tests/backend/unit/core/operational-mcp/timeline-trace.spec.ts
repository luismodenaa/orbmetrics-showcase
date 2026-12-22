import * as assert from "node:assert/strict";
import { it } from "node:test";
import { TimelineTraceRepository } from "@orbmetrics/core/operational-mcp/repositories/timeline-trace.repository";
import { TimelineTraceService } from "@orbmetrics/core/operational-mcp/services/timeline-trace.service";

const NOW = new Date("2026-11-06T12:00:00.000Z");
const FROM = new Date("2026-11-05T12:00:00.000Z");

it("includes a recently observed failure whose deduplicated record was created earlier and labels mutable state",async()=>{
  const lastSeenAt=new Date(NOW.getTime()-60_000);
  const h=harness({sync:[],jobs:[],failures:[{id:"failure-existing",createdAt:new Date("2026-10-01T00:00:00.000Z"),lastSeenAt,
    marketplaceAccountId:"acct-a",queueName:"marketplace.onboarding.core",jobId:"job-a",phase:"items_multiget",status:"pending_manual",classification:"auth_terminal",attemptCount:2}]});
  const result=await h.service.integrationTimeline({marketplaceAccountId:"acct-a"},NOW);
  assert.equal(result.data.length,1);
  const failure=result.data[0];assert.equal(failure.time.toISOString(),lastSeenAt.toISOString());
  assert.ok("observationKind" in failure);assert.equal(failure.observationKind,"MUTABLE_FAILURE_SNAPSHOT");
  assert.ok("stateObservedAt" in failure);assert.equal(failure.stateObservedAt,NOW.toISOString());
  assert.ok("classification" in failure);assert.equal(failure.classification,"auth_terminal");
});

it("requires a server signing key and invalidates cursors when the signing key changes",async()=>{
  assert.throws(()=>new TimelineTraceService({} as never,Buffer.alloc(1)));
  const h=harness(fixtures());
  const first=await h.service.integrationTimeline({marketplaceAccountId:"acct-a",limit:1},NOW);
  let calls=0;
  const rotated=new TimelineTraceService({query:async()=>{calls++;return {sync:[],jobs:[],failures:[]};}} as never,Buffer.alloc(32,7));
  await assert.rejects(rotated.integrationTimeline({marketplaceAccountId:"acct-a",limit:1,cursor:first.page.nextCursor},NOW));
  assert.equal(calls,0);
});

type Row = Record<string, unknown>;
type QueryArgs = { where: Record<string, unknown>; select: Record<string, unknown>; orderBy: Array<Record<string, "asc" | "desc">>; take: number };

function matches(where: Record<string, unknown>, row: Row): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === "AND") return (expected as Record<string, unknown>[]).every(part => matches(part, row));
    if (key === "OR") return (expected as Record<string, unknown>[]).some(part => matches(part, row));
    const actual = row[key];
    if (expected instanceof Date) return actual instanceof Date && actual.getTime() === expected.getTime();
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      return Object.entries(expected as Record<string, unknown>).every(([operator, bound]) => {
        if (operator === "gte") return actual instanceof Date && actual >= (bound as Date);
        if (operator === "lt") return actual instanceof Date && actual < (bound as Date);
        if (operator === "gt") return typeof actual === "string" && actual > String(bound);
        return false;
      });
    }
    return actual === expected;
  });
}

function compareRows(a: Row, b: Row, timeField: string): number {
  const time = (b[timeField] as Date).getTime() - (a[timeField] as Date).getTime();
  return time || String(a.id).localeCompare(String(b.id));
}

function harness(rows: { sync: Row[]; jobs: Row[]; failures: Row[] }, fail = false) {
  const calls: Array<{ model: string; args: QueryArgs }> = [];
  const sql: string[] = [];
  const transactionOptions: unknown[] = [];
  const model = (name: string, data: Row[], field: string) => ({
    findMany: async (args: QueryArgs) => {
      calls.push({ model: name, args });
      if (fail) throw new Error("SENSITIVE_DB_ERROR");
      // Interpret the repository's actual where predicate before sort/take.
      return data.filter(row => matches(args.where, row)).sort((a, b) => compareRows(a, b, field)).slice(0, args.take);
    },
  });
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray) => { sql.push(strings.join("")); },
    syncEvent: model("sync", rows.sync, "createdAt"),
    workerJobExecution: model("job", rows.jobs, "startedAt"),
    operationalSyncFailure: model("failure", rows.failures.map(row=>({...row,lastSeenAt:row.lastSeenAt??row.createdAt})), "lastSeenAt"),
  };
  const prisma = {
    $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>, options: unknown) => {
      transactionOptions.push(options);
      return callback(tx);
    },
  };
  const repository = new TimelineTraceRepository(prisma as never);
  return { service: new TimelineTraceService(repository,Buffer.from("synthetic-cursor-signing-key-1234567890")), calls, sql, transactionOptions };
}

function fixtures() {
  const time = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
  return {
    sync: [
      { id: "sync-b", createdAt: time(1), marketplaceAccountId: "acct-a", queueName: "marketplace.onboarding.core", jobId: "job-a", attempt: 1, eventType: "started", phase: "items", status: "running", message: "PII_SYNC_MESSAGE", metadata: { token: "PII_SYNC_TOKEN" } },
      { id: "sync-a", createdAt: time(1), marketplaceAccountId: "acct-a", queueName: "marketplace.onboarding.core", jobId: "job-a", attempt: 1, eventType: "started", phase: "items", status: "running", message: "PII_SYNC_MESSAGE", metadata: { token: "PII_SYNC_TOKEN" } },
      { id: "sync-old", createdAt: time(8), marketplaceAccountId: "acct-a", queueName: "marketplace.onboarding.core", jobId: "job-a", attempt: 1, eventType: "finished", phase: "items", status: "completed" },
      { id: "other-account", createdAt: time(1), marketplaceAccountId: "acct-b", queueName: "marketplace.onboarding.core", jobId: "job-a", attempt: 1, eventType: "started", phase: "items", status: "running" },
    ],
    jobs: [
      { id: "job-a", startedAt: time(1), marketplaceAccountId: "acct-a", queueName: "marketplace.onboarding.core", jobId: "job-a", attempt: 1, phase: "items", status: "completed", durationMs: 20, workerInstanceId: "worker-1", serviceVersion: "1.2.3", traceId: "trace-1", errorMessage: "PII_JOB_MESSAGE", errorStack: "PII_JOB_STACK", metadata: { payload: "PII_JOB_PAYLOAD" } },
      { id: "job-old", startedAt: time(6), marketplaceAccountId: "acct-a", queueName: "marketplace.onboarding.core", jobId: "job-a", attempt: 1, phase: "items", status: "failed", durationMs: 10, workerInstanceId: "worker-1", serviceVersion: "1.2.2", traceId: "trace-0", errorMessage: "PII_JOB_MESSAGE" },
      { id: "job-other-queue", startedAt: time(1), marketplaceAccountId: "acct-a", queueName: "marketplace.items.reconcile", jobId: "job-a", attempt: 2, phase: "items", status: "failed" },
    ],
    failures: [
      { id: "failure-a", createdAt: time(1), marketplaceAccountId: "acct-a", queueName: "marketplace.onboarding.core", jobId: "job-a", phase: "items", status: "open", classification: "MlRateLimitError", attemptCount: 2, lastErrorMessage: "PII_FAILURE", retryPayload: { token: "PII_FAILURE_TOKEN" } },
      { id: "failure-old", createdAt: time(5), marketplaceAccountId: "acct-a", queueName: "marketplace.onboarding.core", jobId: "job-a", phase: "items", status: "resolved", classification: "TimeoutError", attemptCount: 1 },
      { id: "failure-other-job", createdAt: time(1), marketplaceAccountId: "acct-a", queueName: "marketplace.onboarding.core", jobId: "job-b", phase: "items", status: "open", classification: "Error", attemptCount: 1 },
    ],
  };
}

it("faz paginação global estável entre três fontes, ties, janela fixada e predicados aplicados antes do take", async () => {
  const h = harness(fixtures());
  const base = { marketplaceAccountId: "acct-a", limit: 2 };
  const first = await h.service.integrationTimeline(base, NOW);
  assert.equal(first.status, "unknown");
  assert.equal(first.page.hasMore, true);
  assert.deepEqual(first.data.map((event: Row) => [event.source, event.id]), [["failure", "failure-a"], ["failure", "failure-other-job"]]);
  assert.equal(h.calls.length, 3);
  for (const call of h.calls) {
    assert.equal(call.args.where.marketplaceAccountId, "acct-a");
    assert.equal(call.args.take, 3);
    assert.equal(call.args.select.message, undefined);
    assert.equal(call.args.select.metadata, undefined);
    assert.equal(call.args.select.errorStack, undefined);
    assert.equal(call.args.select.errorMessage, undefined);
    assert.equal(call.args.select.retryPayload, undefined);
  }
  assert.deepEqual(h.transactionOptions, [{ maxWait: 500, timeout: 3000 }]);
  assert.deepEqual(h.sql, ["SET TRANSACTION READ ONLY", "SET LOCAL statement_timeout = '2s'"]);

  const seen = [...first.data.map((event: Row) => `${event.source}:${event.id}`)];
  let page = first;
  const laterNow = new Date("2026-11-06T15:00:00.000Z");
  while (page.page.nextCursor) {
    page = await h.service.integrationTimeline({ ...base, cursor: page.page.nextCursor }, laterNow);
    assert.equal(page.period.to, NOW.toISOString());
    seen.push(...page.data.map((event: Row) => `${event.source}:${event.id}`));
  }
  assert.deepEqual(seen, [
    "failure:failure-a", "failure:failure-other-job", "job:job-a", "job:job-other-queue",
    "sync:sync-a", "sync:sync-b", "failure:failure-old", "job:job-old", "sync:sync-old",
  ]);
  assert.equal(new Set(seen).size, seen.length);
  assert.equal(JSON.stringify(page).includes("other-account"), false);
});

it("jobTrace exige queueName e jobId exatos, respeita período e não mistura outra fila/job", async () => {
  const h = harness(fixtures());
  const result = await h.service.jobTrace({ queueName: "marketplace.onboarding.core", jobId: "job-a", from: FROM.toISOString(), to: NOW.toISOString(), limit: 50 }, NOW);
  assert.equal(result.status, "unknown");
  assert.ok(result.data.length > 0);
  assert.ok(result.data.every((event: Row) => event.queueName === "marketplace.onboarding.core" && event.jobId === "job-a"));
  assert.equal(h.calls.length, 3);
  for (const call of h.calls) {
    assert.equal(call.args.where.queueName, "marketplace.onboarding.core");
    assert.equal(call.args.where.jobId, "job-a");
  }
  assert.equal(JSON.stringify(result).includes("job-other-queue"), false);
  assert.equal(JSON.stringify(result).includes("failure-other-job"), false);
});

it("rejeita filtros e cursores incompatíveis antes de consultar; fixa filtros no cursor", async () => {
  const h = harness(fixtures());
  const invalid: unknown[] = [
    { marketplaceAccountId: "acct-a", limit: 0 },
    { marketplaceAccountId: "acct-a", extra: true },
    { marketplaceAccountId: "acct-a", to: "2026-11-06T12:00:00Z" },
    { marketplaceAccountId: "acct-a", from: "2026-10-29T12:00:00.000Z", to: NOW.toISOString() },
    Object.assign(Object.create({ inherited: true }), { marketplaceAccountId: "acct-a" }),
  ];
  for (const input of invalid) await assert.rejects(h.service.integrationTimeline(input, NOW));
  await assert.rejects(h.service.jobTrace({ queueName: "marketplace.onboarding.core" }, NOW));

  const first = await h.service.integrationTimeline({ marketplaceAccountId: "acct-a", limit: 1 }, NOW);
  const cursor = first.page.nextCursor as string;
  assert.ok(cursor);
  await assert.rejects(h.service.integrationTimeline({ marketplaceAccountId: "acct-b", limit: 1, cursor }, NOW));
  await assert.rejects(h.service.integrationTimeline({ marketplaceAccountId: "acct-a", limit: 2, cursor }, NOW));
  await assert.rejects(h.service.integrationTimeline({ marketplaceAccountId: "acct-a", limit: 1, cursor: `${cursor}!` }, NOW));
  await assert.rejects(h.service.integrationTimeline({ marketplaceAccountId: "acct-a", limit: 1, cursor: "A".repeat(2049) }, NOW));
  assert.equal(h.calls.length, 3, "all invalid filters/cursors must be rejected before the repository");
});

it("recusa cursor com posição adulterada em vez de aceitar uma página divergente", async () => {
  const h = harness(fixtures());
  const first = await h.service.integrationTimeline({ marketplaceAccountId: "acct-a", limit: 1 }, NOW);
  const raw = JSON.parse(Buffer.from(first.page.nextCursor as string, "base64url").toString("utf8")) as Record<string, unknown>;
  raw.id = "tampered-position";
  const altered = Buffer.from(JSON.stringify(raw)).toString("base64url");
  await assert.rejects(h.service.integrationTimeline({ marketplaceAccountId: "acct-a", limit: 1, cursor: altered }, NOW));
  assert.equal(h.calls.length, 3, "tampered cursor must be rejected before any follow-up query");
});

it("reports missing telemetry as unknown and database failures as sanitized unavailable", async () => {
  const empty = harness({ sync: [], jobs: [], failures: [] });
  const noTimeline = await empty.service.integrationTimeline({ marketplaceAccountId: "acct-a" }, NOW);
  const noTrace = await empty.service.jobTrace({ queueName: "marketplace.onboarding.core", jobId: "job-a" }, NOW);
  assert.equal(noTimeline.status, "unknown");
  assert.deepEqual(noTimeline.data, []);
  assert.equal(noTrace.status, "unknown");
  assert.deepEqual(noTrace.data, []);

  const broken = harness(fixtures(), true);
  const unavailable = await broken.service.integrationTimeline({ marketplaceAccountId: "acct-a" }, NOW);
  assert.equal(unavailable.status, "unavailable");
  assert.equal("reason" in unavailable ? unavailable.reason : undefined, "DATABASE_UNAVAILABLE");
  assert.equal(JSON.stringify(unavailable).includes("SENSITIVE_DB_ERROR"), false);
});

it("omits message fields and unsafe text values from returned events", async () => {
  const rows = fixtures();
  rows.sync[0].queueName = "token:provider-secret-synthetic";
  rows.jobs[0].serviceVersion = "Bearer:synthetic-provider-token";
  rows.failures[0].classification = "secret:synthetic-value";
  const h = harness(rows);
  const result = await h.service.integrationTimeline({ marketplaceAccountId: "acct-a" }, NOW);
  const json = JSON.stringify(result);
  const leaked = ["PII_", "payload", "provider-secret-synthetic", "synthetic-provider-token", "secret:synthetic-value"]
    .filter(secret => json.includes(secret));
  assert.deepEqual(leaked, [], "unsafe database text must not escape the timeline response");
});

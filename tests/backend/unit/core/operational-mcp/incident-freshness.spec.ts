import * as assert from "node:assert/strict";
import { it } from "node:test";
import { IncidentFreshnessRepository } from "@orbmetrics/core/operational-mcp/repositories/incident-freshness.repository";
import { IncidentFreshnessService } from "@orbmetrics/core/operational-mcp/services/incident-freshness.service";

const NOW = new Date("2026-11-06T12:00:00.000Z");
const FROM = new Date("2026-11-05T12:00:00.000Z");
const toDate = (hour: number) => new Date(`2026-11-06T${String(hour).padStart(2, "0")}:00:00.000Z`);

function makeService(overrides: Record<string, unknown> = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  let fail = false;
  const repository = {
    incidentEvidence: async (...args: unknown[]) => { calls.push({ method: "incidentEvidence", args }); if (fail) throw new Error("SENSITIVE database error"); return overrides.incident ?? { jobs: [], syncEvents: [], failures: [] }; },
    snapshotRows: async (...args: unknown[]) => { calls.push({ method: "snapshotRows", args }); if (fail) throw new Error("SENSITIVE database error"); return overrides[String(args[0])] ?? []; },
  };
  return { service: new IncidentFreshnessService(repository as never), calls, fail: (value: boolean) => { fail = value; } };
}

function incidentRows() {
  return {
    jobs: [
      { id: "job1", startedAt: toDate(9), status: "failed", queueName: "marketplace.orders.recent.reconcile", marketplace: "SHOPEE", marketplaceAccountId: "acct-a", source: "orbmetrics-workers-heavy", serviceVersion: "v2.4.1", phase: "orders", errorType: "MlRateLimitError", errorMessage: "PII token=synthetic", errorStack: "SECRET_STACK", metadata: { email: "private@example.test", token: "SECRET_TOKEN" }, payload: "SECRET_PAYLOAD" },
      { id: "job2", startedAt: toDate(10), status: "completed", queueName: "marketplace.orders.recent.reconcile", marketplace: "SHOPEE", marketplaceAccountId: "acct-b", source: "orbmetrics-workers-heavy", serviceVersion: "Bearer:synthetic-token", phase: "orders" },
    ],
    syncEvents: [{ id: "sync1", createdAt: toDate(8), status: "failed", eventType: "job_failed", queueName: "marketplace.orders.recent.reconcile", marketplace: "SHOPEE", marketplaceAccountId: "acct-a", source: "workers", phase: "orders", message: "secret PII", metadata: { payload: "secret" } }],
    failures: [{ id: "failure1", firstSeenAt: toDate(7), lastSeenAt: toDate(11), status: "pending_manual", classification: "rate_limit_terminal", queueName: "marketplace.orders.recent.reconcile", marketplace: "SHOPEE", marketplaceAccountId: "acct-a", source: "workers", phase: "orders", attemptCount: 3, lastErrorMessage: "secret", retryPayload: { token: "secret" }, metadata: { email: "private@example.test" } }],
  };
}

it("validates incident inputs before repository access and applies exact filters and bounded window", async () => {
  const { service, calls } = makeService();
  const bad: unknown[] = [null, [], Object.assign(Object.create({ hidden: 1 }), { queueName: "marketplace.orders.recent.reconcile" }),
    Object.defineProperty({}, "marketplace", { enumerable: true, get: () => "SHOPEE" }), { other: true },
    { marketplace: "SHOPEE", queueName: "marketplace.orders.recent.reconcile;DROP" },
    { queueName: "marketplace.orders.reconcile" }, { marketplace: "unknown" },
    { from: "2026-02-30T12:00:00.000Z" }, { from: "2026-10-29T12:00:00.000Z", to: NOW.toISOString() }];
  for (const input of bad) await assert.rejects(service.incidentSummary(input, NOW));
  await assert.rejects(service.dataFreshness({ domain: "sales", extra: true }, NOW));
  await assert.rejects(service.dataFreshness({ marketplaceAccountId: "Bearer-secret" }, NOW));
  assert.equal(calls.length, 0);
  const result = await service.incidentSummary({ from: FROM.toISOString(), to: NOW.toISOString(), queueName: "marketplace.orders.recent.reconcile", marketplace: "SHOPEE" }, NOW);
  assert.deepEqual(calls[0].args, [{ from: FROM, to: NOW, queueName: "marketplace.orders.recent.reconcile", marketplace: "SHOPEE" }]);
  assert.deepEqual(result.period, { from: FROM.toISOString(), to: NOW.toISOString() });
});

it("summarizes sampled evidence without exposing account IDs, private fields, or mutable lastSeen as onset", async () => {
  const { service } = makeService({ incident: incidentRows() });
  const result = await service.incidentSummary({}, NOW);
  assert.equal(result.status, "degraded");
  assert.equal(result.data.affectedAccountsInSample, 1);
  assert.equal(result.data.observedAccountsInSample, 2);
  assert.equal(result.data.probableIncidentStartAt, null);
  assert.equal(result.data.firstObservedAt, toDate(8).toISOString());
  assert.equal(result.data.lastObservedAt, toDate(11).toISOString());
  assert.deepEqual(result.data.correlatedVersions, ["v2.4.1"]);
  assert.deepEqual(result.data.phases, ["orders"]);
  assert.deepEqual(result.data.eventTypes, ["job_failed"]);
  assert.deepEqual(result.data.failureClassCountsInSample, [{ classification: "rate_limit_terminal", count: 1 }]);
  assert.equal(result.data.mutableFailureSnapshots, 1);
  const serialized = JSON.stringify(result);
  for (const hidden of ["acct-a", "acct-b", "private@example.test", "SECRET_TOKEN", "SECRET_STACK", "SECRET_PAYLOAD", "PII", "Bearer:synthetic-token", "lastErrorMessage", "metadata"]) assert.equal(serialized.includes(hidden), false, hidden);
  assert.notEqual(result.data.firstObservedAt, toDate(11).toISOString(), "latest observation is not incident onset");
});

it("marks missing evidence unknown and database errors unavailable without raw error text", async () => {
  const empty = await makeService().service.incidentSummary({}, NOW);
  assert.equal(empty.status, "unknown");
  assert.deepEqual(empty.facts, []);
  const unavailable = makeService(); unavailable.fail(true);
  const failed = await unavailable.service.incidentSummary({}, NOW);
  assert.equal(failed.status, "unavailable");
  assert.equal(JSON.stringify(failed).includes("SENSITIVE"), false);
  assert.equal(JSON.stringify(failed).includes("Error"), false);
  const emptyFreshness = await makeService().service.dataFreshness({}, NOW);
  assert.equal(emptyFreshness.status, "unknown");
  assert.ok(emptyFreshness.data.every(row => row.latestDataAt === null && row.lagAssessment === "unknown"));
  const freshnessDown = makeService(); freshnessDown.fail(true);
  const failedFreshness = await freshnessDown.service.dataFreshness({ domain: "ads" }, NOW);
  assert.equal(failedFreshness.status, "unavailable");
  assert.equal(JSON.stringify(failedFreshness).includes("SENSITIVE"), false);
});

it("uses the actual snapshot domains and omits account identities in both exact and aggregate reads", async () => {
  const sample = [{ marketplaceAccountId: "acct-private", marketplace: "MERCADO_LIVRE", date: new Date("2026-11-05T00:00:00.000Z"), updatedAt: toDate(10), visitsMeasuredAt: toDate(9), itemId: "PRIVATE_ITEM", userId: "PRIVATE_USER", revenue: 123, accessToken: "PRIVATE_TOKEN" }];
  const { service, calls } = makeService({ sales: sample, items: sample, visits: sample, ads: sample });
  const result = await service.dataFreshness({ marketplaceAccountId: "acct-private" }, NOW);
  assert.equal(result.status, "unknown");
  assert.deepEqual(calls.map(c => c.args[0]), ["sales", "items", "visits", "ads"]);
  assert.ok(calls.every(c => (c.args[1] as { marketplaceAccountId?: string }).marketplaceAccountId === "acct-private"));
  assert.equal(result.data.find(row => row.domain === "visits")?.latestDataAt, toDate(9).toISOString());
  assert.equal(result.data.find(row => row.domain === "ads")?.expectedLag, "D-1_CONSOLIDATED_DAY");
  const aggregate = await service.dataFreshness({}, NOW);
  assert.equal(JSON.stringify(aggregate).includes("acct-private"), false);
  for (const hidden of ["PRIVATE_ITEM", "PRIVATE_USER", "PRIVATE_TOKEN", "123"]) assert.equal(JSON.stringify(result).includes(hidden), false);
});

it("caps each snapshot source at 50 and marks aggregate sample truncation", async () => {
  const rows = Array.from({ length: 51 }, (_, i) => ({ marketplaceAccountId: `account-${i}`, marketplace: "SHOPEE", date: toDate(1), updatedAt: toDate(2) }));
  const { service, calls } = makeService({ sales: rows, items: [], visits: [], ads: [] });
  const result = await service.dataFreshness({ domain: "sales" }, NOW);
  assert.equal(calls.length, 1);
  assert.equal(result.data[0].sampledRows, 50);
  assert.equal(result.data[0].sampledAccounts, 50);
  assert.equal(result.data[0].truncated, true);
  assert.equal("truncated" in result && result.truncated, true);
});

it("uses explicit minimal selections and read-only bounded transactions for every query", async () => {
  const statements: string[] = [];
  const args: Array<{ model: string; value: Record<string, unknown> }> = [];
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray) => { statements.push(strings.join("")); },
    workerJobExecution: { findMany: async (value: Record<string, unknown>) => { args.push({ model: "jobs", value }); return []; } },
    syncEvent: { findMany: async (value: Record<string, unknown>) => { args.push({ model: "sync", value }); return []; } },
    operationalSyncFailure: { findMany: async (value: Record<string, unknown>) => { args.push({ model: "failures", value }); return []; } },
    dailyRevenueSnapshot: { findMany: async (value: Record<string, unknown>) => { args.push({ model: "sales", value }); return []; } },
    itemPerformanceSnapshot: { findMany: async (value: Record<string, unknown>) => { args.push({ model: "items", value }); return []; } },
    dailyAdSnapshot: { findMany: async (value: Record<string, unknown>) => { args.push({ model: "ads", value }); return []; } },
  };
  const prisma = { $transaction: async (cb: (value: never) => Promise<unknown>, options: unknown) => { assert.deepEqual(options, { maxWait: 500, timeout: 3000 }); return cb(tx as never); } };
  const repo = new IncidentFreshnessRepository(prisma as never);
  await repo.incidentEvidence({ from: FROM, to: NOW, queueName: "marketplace.orders.recent.reconcile", marketplace: "SHOPEE" });
  for (const domain of ["sales", "items", "visits", "ads"] as const) await repo.snapshotRows(domain, { marketplaceAccountId: "acct-exact" });
  assert.equal(statements.length, 10);
  assert.ok(statements.every((s, i) => i % 2 === 0 ? s === "SET TRANSACTION READ ONLY" : s === "SET LOCAL statement_timeout = '2s'"));
  for (const q of args) {
    assert.equal(q.value.take, 51);
    const select = q.value.select as Record<string, unknown>;
    for (const forbidden of ["userId", "accessToken", "email", "message", "lastErrorMessage", "errorMessage", "errorStack", "metadata", "payload", "retryPayload", "revenue", "itemId"]) assert.equal(select[forbidden], undefined, `${q.model}.${forbidden}`);
  }
  for (const q of args.slice(0, 3)) {
    const where = q.value.where as Record<string, unknown>;
    assert.deepEqual(where.marketplace, "SHOPEE");
    assert.deepEqual(where.queueName, "marketplace.orders.recent.reconcile");
  }
  assert.deepEqual((args[2].value.where as Record<string, unknown>).lastSeenAt, { gte: FROM, lt: NOW });
  assert.deepEqual((args[2].value.where as Record<string, unknown>).status, { in: ["pending_manual", "retrying_manual", "resolved", "ignored", "discarded"] });
  assert.deepEqual((args[3].value.where as Record<string, unknown>).marketplaceAccountId, "acct-exact");
  assert.deepEqual((args[4].value.where as Record<string, unknown>).marketplaceAccountId, "acct-exact");
  assert.deepEqual((args[5].value.where as Record<string, unknown>).marketplaceAccountId, "acct-exact");
  assert.deepEqual((args[6].value.where as Record<string, unknown>).marketplaceAccountId, "acct-exact");
  assert.equal(((args[5].value.select as Record<string, unknown>).visitsMeasuredAt), true);
});

it("returns unknown instead of treating stale snapshot timestamps as collection proof", async () => {
  const old = { marketplaceAccountId: "acct-x", marketplace: "AMAZON", date: new Date("2025-01-01T00:00:00.000Z"), updatedAt: new Date("2025-01-02T00:00:00.000Z") };
  const result = await makeService({ sales: [old] }).service.dataFreshness({ domain: "sales" }, NOW);
  assert.equal(result.status, "unknown");
  assert.equal(result.data[0].latestDataAt, old.date.toISOString());
  assert.equal(result.data[0].latestSnapshotUpdatedAt, old.updatedAt.toISOString());
  assert.equal(result.data[0].lagAssessment, "unknown");
});

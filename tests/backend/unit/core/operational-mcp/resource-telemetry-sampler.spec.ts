import * as assert from "node:assert/strict";
import { it } from "node:test";
import { ResourceTelemetryRepository } from "@orbmetrics/core/operational-mcp/repositories/resource-telemetry.repository";
import { ResourceTelemetrySamplerService } from "@orbmetrics/core/operational-mcp/services/resource-telemetry-sampler.service";
import { IResourceMetricsProvider } from "@orbmetrics/core/operational-mcp/interfaces/i-resource-metrics.provider";

function fakeMetrics(overrides: Partial<IResourceMetricsProvider> = {}): IResourceMetricsProvider {
  let mono = 10_000_000_000n;
  return {
    cpuUsage: () => ({ user: 123_456, system: 45_678 }),
    memoryUsage: () => ({ rss: 90_000_000, heapUsed: 30_000_000, heapTotal: 60_000_000 }),
    monotonicNanoseconds: () => { mono += 5_000_000_000n; return mono; },
    now: () => new Date("2026-11-06T10:00:00.000Z"),
    instanceId: () => "ephemeral-opaque-id",
    serviceVersion: () => "v2.3.4",
    ...overrides,
  };
}

it("records process CPU micros, monotonic elapsed micros, byte counters and fixed process identity", async () => {
  let saved: any;
  const repository = { writeSampleAndPrune: async (row: unknown) => { saved = row; } } as never;
  const sampler = new ResourceTelemetrySamplerService(repository, fakeMetrics());
  assert.deepEqual(await sampler.sampleOnce("orbmetrics-workers-heavy", new Date("2026-11-06T10:05:00.000Z")), { status: "sampled" });
  assert.equal(saved.service, "orbmetrics-workers-heavy");
  assert.equal(saved.instanceId, "ephemeral-opaque-id");
  assert.equal(saved.startedAt.toISOString(), "2026-11-06T10:00:00.000Z");
  assert.equal(saved.sampledAt.toISOString(), "2026-11-06T10:05:00.000Z");
  assert.equal(saved.cpuUserMicros, 123_456n);
  assert.equal(saved.cpuSystemMicros, 45_678n);
  assert.equal(saved.elapsedMicros, 5_000_000n);
  assert.equal(saved.rssBytes, 90_000_000n);
  assert.equal(saved.heapUsedBytes, 30_000_000n);
  assert.equal(saved.heapTotalBytes, 60_000_000n);
  assert.equal(saved.serviceVersion, "v2.3.4");
});

it("rejects undeclared services and invalid process counters without persistence", async () => {
  let writes = 0;
  const sampler = new ResourceTelemetrySamplerService({ writeSampleAndPrune: async () => { writes++; } } as never, fakeMetrics({ memoryUsage: () => ({ rss: -1, heapUsed: 2, heapTotal: 3 }) }));
  assert.equal((await sampler.sampleOnce("mcp-process")).status, "unavailable");
  assert.equal((await sampler.sampleOnce("orbmetrics-api")).status, "unavailable");
  assert.equal((await sampler.sampleOnce("orbmetrics-api", new Date("2026-11-05T10:00:00.000Z"))).status, "unavailable");
  assert.equal(writes, 0);
});

it("prevents overlapping samples and releases the in-flight guard after late completion", async () => {
  let resolve!: () => void;
  let calls = 0;
  const pending = new Promise<void>(r => { resolve = r; });
  const sampler = new ResourceTelemetrySamplerService({ writeSampleAndPrune: async () => { calls++; await pending; } } as never, fakeMetrics());
  const first = sampler.sampleOnce("orbmetrics-api");
  await Promise.resolve();
  assert.deepEqual(await sampler.sampleOnce("orbmetrics-api"), { status: "busy" });
  assert.equal(calls, 1);
  resolve();
  assert.deepEqual(await first, { status: "sampled" });
  assert.deepEqual(await sampler.sampleOnce("orbmetrics-api"), { status: "sampled" });
  assert.equal(calls, 2);
});

it("turns repository failures into sanitized outcomes and always releases the guard", async () => {
  let calls = 0;
  const sampler = new ResourceTelemetrySamplerService({ writeSampleAndPrune: async () => { calls++; if (calls === 1) throw new Error("database password=secret"); } } as never, fakeMetrics());
  const failed = await sampler.sampleOnce("orbmetrics-api");
  assert.deepEqual(failed, { status: "unavailable", reason: "SAMPLE_FAILED" });
  assert.equal(JSON.stringify(failed).includes("secret"), false);
  assert.deepEqual(await sampler.sampleOnce("orbmetrics-api"), { status: "sampled" });
});

it("prunes only a capped set of expired row IDs in a bounded transaction", async () => {
  const calls: Array<{ operation: string; value: any }> = [];
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray) => { calls.push({ operation: "raw", value: strings.join("?") }); },
    operationalResourceSample: {
      create: async (args: unknown) => { calls.push({ operation: "create", value: args }); },
      findMany: async (args: unknown) => { calls.push({ operation: "findMany", value: args }); return [{ id: "old-a" }, { id: "old-b" }]; },
      deleteMany: async (args: unknown) => { calls.push({ operation: "deleteMany", value: args }); },
    },
  };
  const prisma = { $transaction: async (cb: (client: unknown) => Promise<void>, options: unknown) => { assert.deepEqual(options, { maxWait: 500, timeout: 3000 }); await cb(tx); } };
  const repository = new ResourceTelemetryRepository(prisma as never);
  await repository.writeSampleAndPrune({ sampledAt: new Date("2026-11-06T12:00:00.000Z"), service: "orbmetrics-api", instanceId: "opaque", startedAt: new Date("2026-11-06T10:00:00.000Z"), serviceVersion: null, cpuUserMicros: 1n, cpuSystemMicros: 2n, elapsedMicros: 3n, rssBytes: 4n, heapUsedBytes: 5n, heapTotalBytes: 6n });
  assert.equal(calls[0].operation, "raw");
  assert.equal(calls[0].value, "SET LOCAL statement_timeout = '2s'");
  assert.equal(calls[1].operation, "create");
  assert.deepEqual(calls[2].value.where, { sampledAt: { lt: new Date("2026-10-29T12:00:00.000Z") } });
  assert.equal(calls[2].value.take, 500);
  assert.deepEqual(calls[2].value.select, { id: true });
  assert.deepEqual(calls[3].value, { where: { id: { in: ["old-a", "old-b"] } } });
});

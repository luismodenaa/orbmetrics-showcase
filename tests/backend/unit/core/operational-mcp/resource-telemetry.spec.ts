import * as assert from "node:assert/strict";
import { it } from "node:test";
import { ResourceTelemetryRepository } from "@orbmetrics/core/operational-mcp/repositories/resource-telemetry.repository";
import { ResourceTelemetryService } from "@orbmetrics/core/operational-mcp/services/resource-telemetry.service";
import { ResourceSample } from "@orbmetrics/core/operational-mcp/interfaces/resource-telemetry.types";

const now = new Date("2026-11-06T12:00:00.000Z");
const sample = (overrides: Partial<ResourceSample> = {}): ResourceSample => ({
  id: "sample-1", sampledAt: new Date("2026-11-06T11:00:00.000Z"), service: "orbmetrics-workers-heavy",
  instanceId: "opaque-instance-1", startedAt: new Date("2026-11-06T10:00:00.000Z"), serviceVersion: "v1.2.3",
  cpuUserMicros: 1_000_000n, cpuSystemMicros: 500_000n, elapsedMicros: 10_000_000n,
  rssBytes: 200_000_000n, heapUsedBytes: 50_000_000n, heapTotalBytes: 100_000_000n,
  ...overrides,
});

it("resource_health calcula CPU somente entre amostras da mesma instância e filtra no banco", async () => {
  let query: any;
  const rows = [
    sample(),
    sample({ id: "sample-2", sampledAt: new Date("2026-11-06T11:01:00.000Z"), cpuUserMicros: 1_500_000n, cpuSystemMicros: 700_000n, elapsedMicros: 70_000_000n, rssBytes: 250_000_000n, heapUsedBytes: 60_000_000n, serviceVersion: "token=private" }),
    sample({ id: "sample-3", service: "orbmetrics-api", instanceId: "other-instance", startedAt: new Date("2026-11-06T10:30:00.000Z"), sampledAt: new Date("2026-11-06T11:02:00.000Z"), elapsedMicros: 1_000_000n }),
  ];
  const service = new ResourceTelemetryService({ findSamples: async (filter: unknown) => { query = filter; return rows; } } as never);
  rows[2] = sample({ id: "sample-3", service: "orbmetrics-workers-heavy", instanceId: "other-instance", startedAt: new Date("2026-11-06T10:30:00.000Z"), sampledAt: new Date("2026-11-06T11:02:00.000Z"), elapsedMicros: 1_000_000n });
  const result = await service.resourceHealth({ service: "orbmetrics-workers-heavy" }, now);
  assert.deepEqual(query, { from: new Date("2026-11-05T12:00:00.000Z"), to: now, limit: 51, service: "orbmetrics-workers-heavy" });
  assert.equal(result.status, "unknown");
  const data = result.data as any;
  assert.equal(data.processes.length, 2);
  assert.equal(data.processes[0].cpu.percent, 7 / 6);
  assert.equal(data.processes[0].memory.rssDeltaBytes, 50_000_000);
  assert.equal(data.processes[1].cpu.status, "unknown", "single sample cannot produce a CPU delta");
  assert.equal(data.restartCount, null, "different instances may be parallel replicas, not restarts");
  assert.equal(JSON.stringify(result).includes("opaque-instance-1"), true);
  assert.equal(JSON.stringify(result).includes("token=private"), false);
});

it("rejects invalid service filters before querying and reports missing history or DB failure honestly", async () => {
  let calls = 0;
  const service = new ResourceTelemetryService({ findSamples: async () => { calls++; return []; } } as never);
  await assert.rejects(service.resourceHealth({ service: "orbmetrics-workers-heavy;secret" }, now));
  await assert.rejects(service.resourceHealth({ service: "orbmetrics-workers-heavy", extra: true }, now));
  assert.equal(calls, 0);
  assert.equal((await service.resourceHealth({}, now)).status, "unavailable");
  const broken = new ResourceTelemetryService({ findSamples: async () => { throw new Error("token=private; <stack>"); } } as never);
  const result = await broken.resourceHealth({}, now);
  assert.equal(result.status, "unavailable");
  assert.equal(JSON.stringify(result).includes("private"), false);
});

it("keeps CPU unknown for process restarts and regressing monotonic/cumulative counters", async () => {
  const rows = [
    sample({ id: "a", cpuUserMicros: 9n, cpuSystemMicros: 9n, elapsedMicros: 900n }),
    sample({ id: "b", sampledAt: new Date("2026-11-06T11:01:00.000Z"), cpuUserMicros: 8n, cpuSystemMicros: 10n, elapsedMicros: 1_000n }),
    sample({ id: "c", sampledAt: new Date("2026-11-06T11:02:00.000Z"), instanceId: "new-process", startedAt: new Date("2026-11-06T11:02:00.000Z"), elapsedMicros: 1n }),
  ];
  const service = new ResourceTelemetryService({ findSamples: async () => rows } as never);
  const data = (await service.resourceHealth({}, now)).data as any;
  assert.equal(data.processes.find((x: any) => x.instanceId === "opaque-instance-1").cpu.status, "unknown");
  assert.equal(data.processes.find((x: any) => x.instanceId === "new-process").cpu.status, "unknown");
  assert.equal(data.restartCount, null);
});

it("caps output at the requested limit and marks sampled history truncated", async () => {
  const rows = Array.from({ length: 51 }, (_, index) => sample({ id: `sample-${index}`, sampledAt: new Date(Date.UTC(2026, 10, 6, 11, index)), elapsedMicros: BigInt(index + 1) * 1_000_000n }));
  const service = new ResourceTelemetryService({ findSamples: async (_filter: unknown) => rows } as never);
  const result = await service.resourceHealth({ limit: 3 }, now);
  const data = result.data as any;
  assert.equal(data.sampleCount, 3);
  assert.equal(data.truncated, true);
  assert.equal(data.processes[0].sampleCount, 3);
});

it("uses explicit minimal select, stable order, 51-row cap and read-only timeout", async () => {
  const commands: string[] = [];
  let args: any;
  const resultRows = [sample()];
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray) => { commands.push(strings.join("?")); },
    operationalResourceSample: { findMany: async (options: unknown) => { args = options; return resultRows; } },
  };
  const prisma = { $transaction: async (cb: (client: unknown) => Promise<unknown>, options: unknown) => { assert.deepEqual(options, { maxWait: 500, timeout: 3000 }); return cb(tx); } };
  const repository = new ResourceTelemetryRepository(prisma as never);
  await repository.findSamples({ from: new Date("2026-11-05T00:00:00.000Z"), to: now, service: "orbmetrics-api", limit: 51 });
  assert.deepEqual(commands, ["SET TRANSACTION READ ONLY", "SET LOCAL statement_timeout = '2s'"]);
  assert.deepEqual(args.where, { sampledAt: { gte: new Date("2026-11-05T00:00:00.000Z"), lt: now }, service: "orbmetrics-api" });
  assert.deepEqual(args.orderBy, [{ sampledAt: "desc" }, { id: "desc" }]);
  assert.equal(args.take, 51);
  assert.deepEqual(Object.keys(args.select).sort(), ["cpuSystemMicros", "cpuUserMicros", "elapsedMicros", "heapTotalBytes", "heapUsedBytes", "id", "instanceId", "rssBytes", "sampledAt", "service", "serviceVersion", "startedAt"].sort());
  for (const forbidden of ["hostname", "processId", "metadata", "payload", "token", "accountId"]) assert.equal(forbidden in args.select, false);
});

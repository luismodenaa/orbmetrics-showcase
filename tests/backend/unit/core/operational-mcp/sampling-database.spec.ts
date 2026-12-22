import * as assert from "node:assert/strict";
import { it } from "node:test";
import { OperationalSamplingDatabase } from "@orbmetrics/core/operational-mcp/repositories/sampling-database.repository";
it("exige URL dedicada e desconecta no encerramento", async () => {
  const old = process.env.OPERATIONAL_TELEMETRY_DATABASE_URL;
  try {
    delete process.env.OPERATIONAL_TELEMETRY_DATABASE_URL;
    assert.throws(() => new OperationalSamplingDatabase(), /Dedicated/);
    process.env.OPERATIONAL_TELEMETRY_DATABASE_URL = "postgresql://synthetic:synthetic@127.0.0.1:1/synthetic";
    const db = new OperationalSamplingDatabase(); let calls = 0;
    db.$disconnect = async () => { calls++; };
    await db.onModuleDestroy(); assert.equal(calls, 1);
  } finally { if (old === undefined) delete process.env.OPERATIONAL_TELEMETRY_DATABASE_URL; else process.env.OPERATIONAL_TELEMETRY_DATABASE_URL = old; }
});

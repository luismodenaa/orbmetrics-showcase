import * as assert from "node:assert/strict";
import { it } from "node:test";
import { OperationalReadOnlyDatabase, OPERATIONAL_READ_COLUMNS } from "@orbmetrics/core/operational-mcp/repositories/read-only-database.repository";

it("não usa DATABASE_URL e valida o resultado do papel sem propagar erros", async () => {
  const before = process.env.OPERATIONAL_MCP_DATABASE_URL;
  try {
    delete process.env.OPERATIONAL_MCP_DATABASE_URL;
    assert.throws(() => new OperationalReadOnlyDatabase(), /Dedicated/);
    process.env.OPERATIONAL_MCP_DATABASE_URL = "postgresql://synthetic:synthetic@127.0.0.1:1/synthetic";
    for (const rows of [[], [{ unsafe: true, readonly: true }], [{ unsafe: false, readonly: false }], [{ unsafe: false, readonly: true }]]) {
      const db = new OperationalReadOnlyDatabase(); let closed = 0;
      db.$connect = async () => undefined;
      db.$disconnect = async () => { closed++; };
      db.$queryRaw = (async () => rows) as typeof db.$queryRaw;
      if (rows[0]?.unsafe === false && rows[0]?.readonly === true) { await db.onModuleInit(); await db.onModuleDestroy(); }
      else await assert.rejects(db.onModuleInit(), /initialization failed/);
      assert.equal(closed, 1);
    }
    assert.equal(Object.values(OPERATIONAL_READ_COLUMNS).flat().includes("accessToken" as never), false);
  } finally { if (before === undefined) delete process.env.OPERATIONAL_MCP_DATABASE_URL; else process.env.OPERATIONAL_MCP_DATABASE_URL = before; }
});

it("desconecta mesmo se a conexão falha sem expor detalhes do driver", async () => {
  const before = process.env.OPERATIONAL_MCP_DATABASE_URL;
  try {
    process.env.OPERATIONAL_MCP_DATABASE_URL = "postgresql://synthetic:synthetic@127.0.0.1:1/synthetic";
    const db = new OperationalReadOnlyDatabase(); let disconnects = 0;
    db.$connect = async () => { throw new Error("synthetic-secret"); };
    db.$disconnect = async () => { disconnects++; };
    await assert.rejects(db.onModuleInit(), error => error instanceof Error && error.message === "Operational read-only database initialization failed");
    assert.equal(disconnects, 1);
  } finally { if (before === undefined) delete process.env.OPERATIONAL_MCP_DATABASE_URL; else process.env.OPERATIONAL_MCP_DATABASE_URL = before; }
});

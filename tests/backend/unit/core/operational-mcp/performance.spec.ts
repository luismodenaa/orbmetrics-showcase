import * as assert from "node:assert/strict";
import { it } from "node:test";
import { PerformanceRepository } from "@orbmetrics/core/operational-mcp/repositories/performance.repository";
import { PerformanceService } from "@orbmetrics/core/operational-mcp/services/performance.service";

it("consulta estatísticas sem SQL de usuários e retorna somente agregados", async () => {
  const sql: string[] = [];
  const tx = {
    $executeRaw: async (strings: TemplateStringsArray) => { sql.push(strings.join("")); },
    $queryRaw: async (strings: TemplateStringsArray) => {
      sql.push(strings.join(""));
      return [{ connections: 2n, max_connections: 100, waiting_locks: 0n, visible_transactions: 1n, oldest_transaction_seconds: 3, blocks_read: 7n, blocks_hit: 20n, query: "secret-synthetic" }];
    },
  };
  const prisma = { $transaction: async (fn: (value: typeof tx) => unknown, options: unknown) => {
    assert.deepEqual(options, { maxWait: 500, timeout: 3000 }); return fn(tx);
  } };
  const service = new PerformanceService(new PerformanceRepository(prisma as never));
  const result = await service.databaseHealth({}, new Date("2026-01-01T00:00:00.000Z"));
  assert.equal(result.status, "unknown");
  assert.equal(result.data.connections, 2);
  assert.ok(!JSON.stringify(result).includes("secret-synthetic"));
  assert.match(sql[0], /READ ONLY/);
  assert.match(sql[1], /statement_timeout/);
  assert.doesNotMatch(sql[2], /\bquery\b|\bpid\b/i);
});

it("rejeita entrada antes da consulta e sanitiza erro do banco", async () => {
  let calls = 0;
  const service = new PerformanceService({ databaseSnapshot: async () => { calls++; throw new Error("secret-synthetic"); } } as never);
  await assert.rejects(service.databaseHealth({ sql: "select" }), /Invalid/);
  assert.equal(calls, 0);
  const result = await service.databaseHealth({});
  assert.equal(result.status, "unavailable");
  assert.ok(!JSON.stringify(result).includes("secret-synthetic"));
});

it("omite tabelas desconhecidas e contadores nulos ou inseguros", async () => {
  const row = {connections:-1n,max_connections:100,waiting_locks:0n,visible_transactions:1n,oldest_transaction_seconds:NaN,blocks_read:null,blocks_hit:BigInt(Number.MAX_SAFE_INTEGER)+1n,table_stats:[{table_name:"private",live_rows:1,dead_rows:1,sequential_scans:1,index_scans:1},{table_name:"WorkerJobExecution",live_rows:-1,dead_rows:2,sequential_scans:3,index_scans:null}]};
  const service = new PerformanceService({databaseSnapshot:async()=>row} as never);
  const output=await service.databaseHealth({});
  assert.equal(output.data.connections,null);assert.equal(output.data.blocksRead,null);assert.equal(output.data.blocksHit,null);assert.equal(output.data.oldestVisibleTransactionSeconds,null);
  assert.deepEqual(output.data.tableStatistics,[{table:"WorkerJobExecution",estimatedLiveRows:null,estimatedDeadRows:2,sequentialScans:3,indexScans:null}]);
  for(const invalid of [null, [], {extra:1},Object.create({})]) await assert.rejects(service.databaseHealth(invalid));
  await assert.rejects(service.databaseHealth({},new Date(NaN)));
});
it("rejeita snapshot ausente",async()=>{
  const tx={$executeRaw:async()=>undefined,$queryRaw:async()=>[]};
  const repo=new PerformanceRepository({$transaction:async (fn:(v:typeof tx)=>unknown)=>fn(tx)} as never);
  await assert.rejects(repo.databaseSnapshot(),/DATABASE_SNAPSHOT_UNAVAILABLE/);
});

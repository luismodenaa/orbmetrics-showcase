import * as assert from "node:assert/strict";
import { it } from "node:test";
import { SqlTelemetrySamplerService } from "@orbmetrics/core/operational-mcp/services/sql-telemetry-sampler.service";
it("impede sobreposição e sanitiza falha", async () => {
  let release!: (value: boolean) => void;
  const sampler = new SqlTelemetrySamplerService({ sample: () => new Promise<boolean>(resolve => { release = resolve; }) } as never);
  const first = sampler.sampleOnce();
  assert.equal((await sampler.sampleOnce()).status, "busy");
  release(true); assert.equal((await first).status, "sampled");
  const bad = new SqlTelemetrySamplerService({ sample: async () => { throw new Error("private"); } } as never);
  assert.deepEqual(await bad.sampleOnce(), { status: "unavailable" });
});

it("coleta e retém apenas dados numéricos limitados em transação", async () => {
  const { TopSqlRepository } = await import("@orbmetrics/core/operational-mcp/repositories/top-sql.repository");
  const queries: string[] = [], writes: unknown[] = [];
  const reset = new Date("2025-12-01T00:00:00.000Z");
  const tx = {
    $executeRaw: async (s: TemplateStringsArray) => { queries.push(s.join("")); },
    $queryRaw: async (s: TemplateStringsArray) => {
      const sql = s.join(""); queries.push(sql);
      if (sql.includes("pg_extension")) return [{ enabled: true }];
      if (sql.includes("statements_info")) return [{ stats_reset: reset, dealloc: 0n }];
      if (sql.includes("current_database() AS database_name")) return [{ database_name: "synthetic", role_name: "synthetic-app" }];
      return [{ query_id: "12", calls: 3n, total_exec_time: 9, shared_blks_read: 1n, shared_blks_hit: 2n, query: "private" }];
    },
    operationalSqlCapture: {
      create: async (arg: unknown) => { writes.push(arg); },
      findMany: async (arg: unknown) => { writes.push(arg); return [{ id: "old" }]; },
      deleteMany: async (arg: unknown) => { writes.push(arg); },
    },
  };
  const repo = new TopSqlRepository({ $transaction: async (fn: (x: typeof tx) => unknown, options: unknown) => { assert.deepEqual(options, { maxWait: 500, timeout: 3000 }); return fn(tx); } } as never);
  assert.equal(await repo.sample(new Date("2026-01-01T00:00:00.000Z")), true);
  assert.ok(queries.some(q => q.includes("LIMIT 51")));
  assert.ok(queries.every(q => !/\bquery\s*[,\n]/i.test(q)));
  assert.ok(!JSON.stringify(writes, (_key, v) => typeof v === "bigint" ? v.toString() : v).includes("private"));
  assert.deepEqual(writes[2], { where: { id: { in: ["old"] } } });
});

it("valida extensão, identidade, reset e limites antes de persistir", async () => {
  const { TopSqlRepository } = await import("@orbmetrics/core/operational-mcp/repositories/top-sql.repository");
  const reset = new Date("2025-12-01T00:00:00.000Z"), now = new Date("2026-01-01T00:00:00.000Z");
  let enabled = true, identities: unknown[] = [{database_name:"db",role_name:"role"}], resets: unknown[] = [{stats_reset:reset,dealloc:0n}], nextReset: unknown[] | undefined;
  const item = {query_id:"1", calls:1n,total_exec_time:1,shared_blks_read:1n,shared_blks_hit:1n};
  let rows: Array<typeof item | Record<string, unknown>> = [item]; let created: any, deletes = 0, infoCalls = 0;
  const tx = {
    $executeRaw: async () => undefined,
    $queryRaw: async (s: TemplateStringsArray) => {
      const q=s.join("");
      if(q.includes("pg_extension")) return [{enabled}];
      if(q.includes("statements_info")) return ++infoCalls === 2 && nextReset ? nextReset : resets;
      if(q.includes("current_database() AS database_name")) return identities;
      return rows;
    },
    operationalSqlCapture: {create:async (arg:unknown)=>{created=arg;},findMany:async()=>[],deleteMany:async()=>{deletes++;},findFirst:async()=>null},
  };
  const repo = new TopSqlRepository({$transaction:async (f:(x:typeof tx)=>unknown)=>f(tx)} as never);
  enabled = false; assert.equal(await repo.sample(now),false); assert.equal(await repo.captures(reset,now),null); enabled = true;
  identities = []; infoCalls=0; await assert.rejects(repo.sample(now),/INVALID_SOURCE/); identities = [{database_name:"db",role_name:"role"}];
  for(const v of [null,new Date(NaN),now,new Date("2027-01-01T00:00:00Z")]) { resets=[{stats_reset:v,dealloc:0n}];infoCalls=0;if(v===now) continue;await assert.rejects(repo.sample(now),/INVALID_RESET/); }
  resets=[{stats_reset:reset,dealloc:0n}]; nextReset=[{stats_reset:reset,dealloc:1n}];infoCalls=0;await assert.rejects(repo.sample(now),/STATS_RESET/);nextReset=undefined;
  for (const bad of [{...item,query_id:null},{...item,query_id:"invalid"},{...item,calls:-1n},{...item,shared_blks_read:-1n},{...item,shared_blks_hit:-1n},{...item,total_exec_time:NaN},{...item,total_exec_time:-1}]) {rows=[bad];infoCalls=0;await assert.rejects(repo.sample(now),/INVALID_SAMPLE/);}
  rows=[item,item];infoCalls=0;await assert.rejects(repo.sample(now),/INVALID_SAMPLE/);
  rows=Array.from({length:51},(_,i)=>({...item,query_id:String(i)}));infoCalls=0;await repo.sample(now);assert.equal(created.data.truncated,true);assert.equal(created.data.metrics.create.length,50);assert.equal(deletes,0);
  rows=[];infoCalls=0;await repo.sample(now);assert.deepEqual(created.data.metrics.create,[]);
  const captures=await repo.captures(reset,now);assert.deepEqual(captures,{first:null,last:null});
});

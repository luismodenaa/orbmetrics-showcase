import * as assert from "node:assert/strict";
import { it } from "node:test";
import { TopSqlService } from "@orbmetrics/core/operational-mcp/services/top-sql.service";

const now = new Date("2026-01-02T00:00:00.000Z");
const metric = (calls: bigint, totalExecMs: number) => ({ queryId: "123", calls, totalExecMs, sharedRead: calls, sharedHit: calls });
const capture = (hour: number, calls: bigint, ms: number) => ({ capturedAt: new Date(Date.UTC(2026,0,1,hour)), statsResetAt: new Date("2025-12-31T00:00:00.000Z"), sourceKey: "synthetic-source", dealloc: 0n, truncated: false, metrics: [metric(calls, ms)] });
it("calcula deltas e não expõe SQL acumulado", async () => {
  const service = new TopSqlService({ captures: async () => ({ first: capture(1, 2n, 8), last: capture(2, 5n, 20) }) } as never);
  const result = await service.topSql({}, now);
  assert.equal(result.status, "unknown");
  assert.deepEqual(result.data.rows, [{ queryId: "123", calls: 3, totalTimeMs: 12, meanTimeMs: 4, reads: 3, hits: 3 }]);
});
it("informa ausência de extensão, baseline, reset e regressão", async () => {
  let data: unknown = null;
  const service = new TopSqlService({ captures: async () => data } as never);
  assert.equal(((await service.topSql({}, now)).data as { reason?: string }).reason, "EXTENSION_UNAVAILABLE");
  data = { first: capture(1, 2n, 8), last: capture(1, 2n, 8) };
  assert.equal(((await service.topSql({}, now)).data as { reason?: string }).reason, "NO_BASELINE");
  data = { first: capture(1, 2n, 8), last: { ...capture(2, 4n, 10), statsResetAt: now } };
  assert.equal(((await service.topSql({}, now)).data as { reason?: string }).reason, "STATS_RESET");
  data = { first: capture(1, 3n, 8), last: capture(2, 2n, 10) };
  assert.equal(((await service.topSql({}, now)).data as { reason?: string }).reason, "COUNTER_REGRESSION_OR_OVERFLOW");
  await assert.rejects(service.topSql({ limit: 51 }, now));
  data = { first: capture(1, 2n, 8), last: { ...capture(2, 4n, 10), sourceKey: "another-role" } };
  assert.equal(((await service.topSql({}, now)).data as { reason?: string }).reason, "SOURCE_CHANGED");
  data = { first: capture(1, 2n, 8), last: { ...capture(2, 4n, 10), dealloc: 1n } };
  assert.equal(((await service.topSql({}, now)).data as { reason?: string }).reason, "CLASSES_EVICTED");
});

it("rejeita contadores inconsistentes, preserva ausência de baseline e sanitiza erro", async () => {
  const first = capture(1, 2n, 8);
  let last = capture(2, 2n, 8);
  let fail = false;
  const service = new TopSqlService({ captures: async () => { if (fail) throw Error("secret"); return { first, last }; } } as never);
  assert.deepEqual((await service.topSql({},now)).data.rows, []);
  const cases = [
    { ...metric(2n, 9) }, { ...metric(3n, 7) }, { ...metric(3n, NaN) },
    { ...metric(BigInt(Number.MAX_SAFE_INTEGER) + 4n, 20) },
    { ...metric(3n, 20), sharedRead: 1n }, { ...metric(3n, 20), sharedHit: 1n },
  ];
  for (const value of cases) {
    last = { ...capture(2, 2n, 8), metrics: [value] };
    assert.equal(((await service.topSql({},now)).data as {reason?:string}).reason,"COUNTER_REGRESSION_OR_OVERFLOW");
  }
  last = { ...capture(2, 3n, 10), metrics: [{ ...metric(99n, 500), queryId:"456" }] };
  const result = await service.topSql({},now);
  assert.deepEqual(result.data.rows, []);
  assert.equal((result.data as {unmatchedClasses?:number}).unmatchedClasses,1);
  fail = true;
  const unavailable = await service.topSql({},now);
  assert.equal(unavailable.status,"unavailable"); assert.ok(!JSON.stringify(unavailable).includes("secret"));
});
it("ordena deltas e limita resultados", async () => {
  const first = { ...capture(1, 1n, 1), metrics: [{...metric(1n,1),queryId:"1"},{...metric(1n,1),queryId:"2"}] };
  const last = { ...capture(2, 2n, 2), metrics: [{...metric(4n,20),queryId:"1"},{...metric(3n,30),queryId:"2"}] };
  const service = new TopSqlService({captures:async () => ({first,last})} as never);
  for (const sortBy of ["total_time","mean_time","calls","reads"]) {
    const result = await service.topSql({sortBy,limit:1},now);
    assert.equal(result.data.rows.length,1);
    assert.equal(result.data.rows[0].queryId,sortBy === "calls" || sortBy === "reads" ? "1" : "2");
    assert.equal((result.data as {truncated?:boolean}).truncated,true);
  }
});
it("recusa amostras ausentes e preserva desempate determinístico",async()=>{
  let result: unknown={first:null,last:capture(2,2n,2)};
  const service=new TopSqlService({captures:async()=>result} as never);
  assert.equal(((await service.topSql({},now)).data as {reason?:string}).reason,"NO_BASELINE");
  result={first:capture(1,1n,1),last:null};
  assert.equal(((await service.topSql({},now)).data as {reason?:string}).reason,"NO_BASELINE");
  result={first:{...capture(1,1n,1),metrics:[{...metric(1n,1),queryId:"2"},{...metric(1n,1),queryId:"1"}]},last:{...capture(2,2n,2),metrics:[{...metric(2n,2),queryId:"2"},{...metric(2n,2),queryId:"1"}]}};
  assert.deepEqual((await service.topSql({},now)).data.rows.map(r=>r.queryId),["1","2"]);
});

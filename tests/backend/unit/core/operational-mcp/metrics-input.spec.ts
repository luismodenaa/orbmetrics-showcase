import * as assert from "node:assert/strict";
import { it } from "node:test";
import { parseMetricsInput } from "@orbmetrics/core/operational-mcp/helpers/metrics-input";
import { TopSqlService } from "@orbmetrics/core/operational-mcp/services/top-sql.service";
const now = new Date("2026-03-01T00:00:00.000Z");
it("rejeita entradas inválidas antes de consultar SQL", async () => {
  let calls = 0;
  const service = new TopSqlService({ captures: async () => { calls++; return null; } } as never);
  const getter = Object.defineProperty({}, "limit", { enumerable:true, get() { throw Error("getter invoked"); } });
  const symbol = { [Symbol("x")]: 1 };
  const input: unknown[] = [null, [], Object.create({}), getter, symbol, {extra:1}, {limit:0}, {limit:51}, {limit:1.5}, {limit:"1"}, {sortBy:"query"}, {period:null}, {period:{}}, {period:{from:"2026-02-30T00:00:00.000Z",to:now.toISOString()}}, {period:{from:"2026-02-20T00:00:00.000Z",to:now.toISOString()}}, {period:{from:now.toISOString(),to:now.toISOString()}}, {period:{from:"2026-02-28T00:00:00Z",to:now.toISOString()}}, {period:{from:"2026-02-28T00:00:00.000Z",to:"2026-03-02T00:00:00.000Z"}}];
  for (const value of input) await assert.rejects(service.topSql(value, now), /Invalid/);
  assert.equal(calls,0);
  assert.throws(() => parseMetricsInput({}, "sql", new Date(NaN)), /Invalid/);
  assert.throws(() => parseMetricsInput({service:"unknown"}, "resource", now), /Invalid/);
  assert.throws(() => parseMetricsInput({period:{from:"2026-02-28T00:00:00.000Z",to:"2026-03-01T00:00:00.000Z",x:1}}, "sql", now), /Invalid/);
});
it("aceita limites, sete dias exatos, ordenações e serviços permitidos", () => {
  for (const sortBy of ["total_time","mean_time","calls","reads"]) assert.equal(parseMetricsInput({sortBy,limit:1},"sql",now).sortBy,sortBy);
  assert.equal(parseMetricsInput({limit:50,period:{from:"2026-02-22T00:00:00.000Z",to:now.toISOString()}},"sql",now).limit,50);
  assert.equal(parseMetricsInput({service:"orbmetrics-api"},"resource",now).service,"orbmetrics-api");
  assert.equal(parseMetricsInput({},"resource",now).service,undefined);
});
it("não avalia getter nem aceita campo de data oculto",()=>{
  const p=Object.defineProperty({to:now.toISOString()},"from",{enumerable:true,get(){throw Error("getter");}});
  assert.throws(()=>parseMetricsInput({period:p},"sql",now),/Invalid/);
  const q=Object.defineProperty({to:now.toISOString()},"from",{enumerable:false,value:"2026-02-28T00:00:00.000Z"});
  assert.throws(()=>parseMetricsInput({period:q},"sql",now),/Invalid/);
  assert.throws(()=>parseMetricsInput({period:{other:1,to:now.toISOString()}},"sql",now),/Invalid/);
});
it("estado de fila degrada com falha do banco e preserva a indisponibilidade Redis",async()=>{
  const {QueueSchedulerService}=await import("@orbmetrics/core/operational-mcp/services/queue-scheduler.service");
  const db={queueExecutions:async()=>{throw Error("private");}};
  const redis={queueStates:async()=>({status:"unknown",data:{queues:[]}})};
  const service=new QueueSchedulerService(db as never,redis as never);
  const output=await service.queueHealth({},now);
  assert.equal(output.status,"degraded");assert.equal(output.reason,"DATABASE_UNAVAILABLE");
  assert.ok(!JSON.stringify(output).includes("private"));
  const badRedis=new QueueSchedulerService({queueExecutions:async()=>[]} as never,{queueStates:async()=>{throw Error("secret");}} as never);
  const result=await badRedis.queueHealth({},now);
  assert.equal(result.data.queueState.status,"unavailable");assert.ok(!JSON.stringify(result).includes("secret"));
});
it("sanitize executores e reconhece truncamento das últimas execuções",async()=>{
  const {QueueSchedulerService}=await import("@orbmetrics/core/operational-mcp/services/queue-scheduler.service");
  const rows=Array.from({length:51},(_,i)=>({queueName:"private secret",status:i===0?"failed":"unrecognized",errorType:"secret"}));
  const service=new QueueSchedulerService({queueExecutions:async()=>rows} as never);
  const result=await service.queueHealth({},now);
  assert.equal((result as {truncated?:boolean}).truncated,true);assert.equal(result.data.sampledExecutions,50);
  assert.ok(!JSON.stringify(result).includes("secret"));
});
it("scheduler ignora horários inválidos e não fabrica sequência quando amostra truncada",async()=>{
  const {QueueSchedulerService}=await import("@orbmetrics/core/operational-mcp/services/queue-scheduler.service");
  const rows=Array.from({length:51},(_,i)=>({schedulerName:i===0?"secret stuff":"scheduler.example",status:"failed",startedAt:i===0?null:new Date("2026-02-28T23:00:00.000Z"),finishedAt:null,durationMs:-1,jobsEnqueued:1.5}));
  const service=new QueueSchedulerService({schedulerExecutions:async()=>rows} as never);
  const result=await service.schedulerHealth({},now);
  assert.equal((result as {truncated?:boolean}).truncated,true);assert.equal(result.data.schedulers.length,1);
  assert.equal(result.data.schedulers[0].durationMs,null);assert.equal(result.data.schedulers[0].jobsEnqueued,null);
  assert.equal("observedConsecutiveFailures" in result.data.schedulers[0],false);
});

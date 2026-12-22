import * as assert from "node:assert/strict";
import { it } from "node:test";
import { OperationalMcpService } from "@orbmetrics/core/operational-mcp/services/operational-mcp.service";
import { QueueSchedulerService } from "@orbmetrics/core/operational-mcp/services/queue-scheduler.service";
import { OperationalRedisRepository } from "@orbmetrics/core/operational-mcp/repositories/operational-redis.repository";

it("keeps live Redis evidence independent of persisted queue execution failures", async () => {
  const live = { status:"unknown",data:{queues:[{queueName:"marketplace.items.reconcile",waiting:3}]}};
  const reader={queueStates:async()=>live} as never;
  const service=new QueueSchedulerService({queueExecutions:async()=>[]} as never,reader);
  const result=await service.queueHealth({});
  assert.deepEqual(result.data.queueState,live);
  assert.ok(result.sources.includes("Redis"));
  const down=new QueueSchedulerService({queueExecutions:async()=>{throw new Error("private");}} as never,reader);
  const partial=await down.queueHealth({});
  assert.equal(partial.status,"degraded");
  assert.deepEqual(partial.data.queueState,live);
  const unavailable=new QueueSchedulerService({queueExecutions:async()=>[]} as never,{queueStates:async()=>{throw new Error("private");}} as never);
  assert.ok(!JSON.stringify(await unavailable.queueHealth({})).includes("private"));
});

it("does not equate a Redis PING with API or job health and releases admission after failure", async () => {
  let fail=false;
  const service=new OperationalMcpService({recentHeartbeats:async()=>{if(fail)throw new Error("private");return [];},accounts:async()=>[]} as never,
    {ping:async()=>({status:"healthy",data:{check:"PING_ONLY"}})} as never);
  const result=await service.systemHealth();
  assert.equal(result.data.redis,"healthy");
  assert.equal(result.data.api,"unknown");
  assert.equal(result.status,"unknown");
  fail=true;
  const down=await service.systemHealth();
  assert.equal(down.data.redis,"healthy");
  assert.equal(down.data.database,"unavailable");
  assert.ok(!JSON.stringify(down).includes("private"));
  assert.notEqual((await service.accountDiagnostic({userId:"synthetic-user"})).reason,"BUSY");
});

it("connects a lazy Redis client once before issuing read commands with offline queue disabled", async () => {
  let connects=0;
  const client={status:"wait",connect:async()=>{connects++;client.status="ready";},ping:async()=>"PONG",pipeline:()=>{throw new Error("unused");},disconnect:()=>{}};
  const reader=new OperationalRedisRepository(client);
  assert.equal((await reader.ping()).status,"healthy");
  assert.equal((await reader.ping()).status,"healthy");
  assert.equal(connects,1);
  reader.onModuleDestroy();
  assert.equal((await reader.ping()).status,"unavailable");
  const ended=new OperationalRedisRepository({...client,status:"end"});
  assert.equal((await ended.ping()).status,"unavailable");
  ended.onModuleDestroy();
});

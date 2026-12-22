import * as assert from "node:assert/strict";
import { it } from "node:test";
import { OperationalMcpRepository } from "@orbmetrics/core/operational-mcp/repositories/operational-mcp.repository";
import { OperationalMcpService } from "@orbmetrics/core/operational-mcp/services/operational-mcp.service";

it("account diagnostic includes only a safe recent failure and recommends investigation without treating lastSyncAt as success",async()=>{
  const now=new Date("2026-11-06T12:00:00.000Z");let calls=0;
  const service=new OperationalMcpService({accounts:async(filter:unknown,period:unknown)=>{
    calls++;assert.deepEqual(filter,{marketplaceAccountId:"acct-a"});assert.deepEqual(period,{from:new Date("2026-11-05T12:00:00.000Z"),to:now});
    return [{id:"acct-a",marketplace:"MERCADO_LIVRE",isActive:true,tokenStatus:"invalid",syncStatus:"error",lastSyncAt:now,
      operationalSyncFailures:[{classification:"auth_terminal",status:"pending_manual",queueName:"marketplace.onboarding.core",phase:"items_multiget",lastSeenAt:now,lastErrorMessage:"PRIVATE_FAILURE_MESSAGE"}]}];
  }} as never);
  const result=await service.accountDiagnostic({marketplaceAccountId:"acct-a"},now);
  assert.equal(calls,1);assert.equal(result.data[0].latestOperationalFailure.classification,"auth_terminal");
  assert.equal(result.data[0].lastSuccessfulSyncAt,null);assert.ok(result.nextSteps.length>0);
  assert.ok(!JSON.stringify(result).includes("PRIVATE_FAILURE_MESSAGE"));
});

it("account and heartbeat projections suppress unsafe text even in selected string fields",async()=>{
  const secret="synthetic-private-value";
  const service=new OperationalMcpService({accounts:async()=>[{id:`token:${secret}`,marketplace:secret,isActive:secret,
    billingSuspendedAt:secret,tokenStatus:secret,syncStatus:secret,lastSyncAt:secret,actionRequiredReason:secret,
    onboardingState:{status:secret,currentPhase:secret,lastCheckpointAt:secret}}],
    recentHeartbeats:async()=>[{serviceName:secret,status:secret,serviceVersion:`Bearer:${secret}`,lastHeartbeatAt:secret}]} as never);
  assert.ok(!JSON.stringify(await service.accountDiagnostic({userId:"synthetic-user"})).includes(secret));
  assert.ok(!JSON.stringify(await service.systemHealth()).includes(secret));
});

it("rejects account accessor/prototype filters before querying and bounds concurrent requests",async()=>{
  let queried=0;let release:()=>void=()=>undefined;
  const waiting=new Promise<void>(resolve=>{release=resolve;});
  const service=new OperationalMcpService({accounts:async()=>{queried++;await waiting;return [];},recentHeartbeats:async()=>[]} as never);
  const accessor=Object.defineProperty({},"userId",{enumerable:true,get:()=>{throw new Error("must not read");}});
  await assert.rejects(service.accountDiagnostic(accessor));
  await assert.rejects(service.accountDiagnostic(Object.assign(Object.create({}),{userId:"x"})));
  assert.equal(queried,0);
  const first=service.accountDiagnostic({userId:"x"});
  assert.equal((await service.accountDiagnostic({userId:"x"})).reason,"BUSY");
  assert.equal((await service.systemHealth()).reason,"BUSY");
  release();await first;assert.equal((await service.systemHealth()).status,"unknown");
});

it("repository pede apenas campos seguros em transação limitada e somente leitura", async () => {
  const sql: string[] = [], calls: any[] = [];
  const tx = { $executeRaw: async (strings: TemplateStringsArray) => {sql.push(strings.join(""));},
    marketplaceAccount: {findMany:async (args:unknown) => {calls.push(args);return [];}},
    workerHeartbeat: {findMany:async (args:unknown) => {calls.push(args);return [];}} };
  const repo = new OperationalMcpRepository({$transaction:async (fn:any, opts:unknown) => {calls.push(opts);return fn(tx);}} as never);
  await repo.accounts({marketplaceAccountId:"acct"});
  await repo.recentHeartbeats(new Date("2026-01-01"),new Date("2026-01-02"));
  assert.deepEqual(sql,["SET TRANSACTION READ ONLY","SET LOCAL statement_timeout = '2s'","SET TRANSACTION READ ONLY","SET LOCAL statement_timeout = '2s'"]);
  assert.equal(calls[1].take,51); assert.equal(calls[3].take,51);
  assert.equal(calls[1].select.accessToken,undefined); assert.equal(calls[3].select.metadata,undefined);
});

it("service rejeita entradas, filtra campos perigosos e falha fechada", async () => {
  let queries = 0;
  const repository = { accounts:async () => {queries++; return [{id:"a",marketplace:"ML",isActive:true,tokenStatus:"healthy",syncStatus:"pending",accessToken:"SECRET",onboardingState:{status:"idle",currentPhase:"items",itemIdsBuffer:"SECRET"}}];}, recentHeartbeats:async () => { throw new Error("SECRET"); } };
  const service = new OperationalMcpService(repository as never);
  await assert.rejects(service.accountDiagnostic({userId:"x",unknown:true}));
  assert.equal(queries,0);
  const result = await service.accountDiagnostic({userId:"x"},new Date("2026-01-01"));
  assert.equal(JSON.stringify(result).includes("SECRET"),false);
  const health = await service.systemHealth(new Date("2026-01-01"));
  assert.equal(health.status,"unavailable"); assert.equal(JSON.stringify(health).includes("SECRET"),false);
});

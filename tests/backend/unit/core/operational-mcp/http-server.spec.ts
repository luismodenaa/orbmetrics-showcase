import * as assert from "node:assert/strict";
import { it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { AddressInfo } from "node:net";
import { request as httpRequest } from "node:http";
import { createOperationalHttpServer } from "../../../../../apps/operational-mcp/src/transport/http-server";
import { OperationalAuditRecord } from "../../../../../apps/operational-mcp/src/audit/operational-audit";
import { OperationalHttpOptions } from "../../../../../apps/operational-mcp/src/transport/operational-http-options";
import { OperationalMcpTool } from "@orbmetrics/core/operational-mcp/helpers/request-policy";

const secret = "synthetic-key-123456789012345678901234567890";
const rotatedSecret = "synthetic-rotated-key-12345678901234567890";
async function fixture(extra: Partial<OperationalHttpOptions> = {}) {
  const audit: OperationalAuditRecord[] = [];
  let calls = 0;
  const executions: Array<{ tool: OperationalMcpTool; input: unknown }> = [];
  let credential = {id:"test-reader",secret};
  const { execute: executeOverride, audit: auditOverride, ...configuration } = extra;
  const server = createOperationalHttpServer({
    version:"synthetic", credential:() => credential, audit:entry => { audit.push(entry); auditOverride?.(entry); },
    execute:async (tool,input) => {
      calls++;
      executions.push({tool,input});
      return executeOverride ? executeOverride(tool,input) : {status:"unknown",data:[],observedAt:"2026-11-06T00:00:00Z"};
    },
    ...configuration,
  });
  await new Promise<void>(resolve => server.listen(0,"127.0.0.1",resolve));
  const url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  return {server,url,audit,executions,calls:() => calls,rotate:() => { credential={...credential,secret:rotatedSecret}; },
    setCredential:(value:{id:string;secret:string}) => { credential=value; },
    close:async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }};
}
const rpc = (method:string,params?:unknown) => JSON.stringify({jsonrpc:"2.0",id:1,method,params});
const request = (url:URL,body:string,token=secret,headers:Record<string,string>={}) => fetch(url,{method:"POST",headers:{authorization:`Bearer ${token}`,"content-type":"application/json",accept:"application/json, text/event-stream",...headers},body});

it("audits structured source unavailability as failure without suppressing its safe diagnostic envelope",async()=>{
  let now=Date.parse("2026-11-06T12:00:00.000Z");
  const f=await fixture({clock:()=>now++,execute:async()=>({status:"unavailable",reason:"DATABASE_UNAVAILABLE",data:[]})});
  try {
    const response=await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}));
    const body=await response.json();assert.equal(body.result.structuredContent.status,"unavailable");
    const outcome=f.audit.find(entry=>entry.tool==="system_health"&&entry.outcome==="FAILED");
    assert.ok(outcome&&outcome.errorCode==="DATABASE_UNAVAILABLE"&&outcome.resultCount===0);
    assert.ok(outcome.durationMs>0,"final audit duration is measured from the admitted request");
  } finally { await f.close(); }
});

it("releases HTTP admission after a disconnected caller's work settles", async()=>{
  let started=0;let ready:()=>void=()=>undefined;
  const bothStarted=new Promise<void>(resolve=>{ready=resolve;});
  const finish:Array<(value:Record<string,unknown>)=>void>=[];
  const f=await fixture({execute:()=>{
    if(++started>2) return Promise.resolve({status:"unknown",data:[]});
    return new Promise<Record<string,unknown>>(resolve=>{
      finish.push(resolve);if(started===2)ready();
    });
  }});
  const sockets=[0,1].map(()=>{
    const req=httpRequest(f.url,{method:"POST",headers:{authorization:`Bearer ${secret}`,"content-type":"application/json","accept":"application/json, text/event-stream","content-length":String(rpc("tools/call",{name:"system_health",arguments:{}}).length)}});
    req.on("error",()=>undefined);req.end(rpc("tools/call",{name:"system_health",arguments:{}}));return req;
  });
  try {
    await bothStarted;
    sockets.forEach(req=>req.destroy());
    await new Promise(resolve=>setTimeout(resolve,25));
    finish.forEach(resolve=>resolve({status:"unknown",data:["synthetic-late-result"]}));
    await new Promise(resolve=>setTimeout(resolve,25));
    const response=await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}));
    assert.equal(response.status,200);
    const text=await response.text();
    assert.ok(!text.includes("synthetic-late-result"));
    assert.equal(JSON.parse(text).result.structuredContent.status,"unknown","the next call must succeed, not merely time out with HTTP 200");
    assert.equal(f.calls(),3);
  } finally { sockets.forEach(req=>req.destroy());await f.close(); }
});

it("audits invalid and busy outcomes and attributes calls to the authenticated credential snapshot", async () => {
  let reads=0;
  const f=await fixture({credential:() => (++reads<=2 ? {id:"old-reader",secret} : {id:"new-reader",secret:secret+"rotated"})});
  try {
    const response=await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}));
    assert.equal(response.status,200);
    assert.equal(reads,2); // startup + authentication, no identity lookup after parse
    assert.equal(f.audit.find(a => a.tool==="system_health" && a.outcome==="SUCCESS")?.credentialId,"old-reader");
    const bad=await request(f.url,rpc("unrecognized"),secret+"rotated");
    assert.equal(bad.status,400);
    assert.ok(f.audit.some(a => a.outcome==="INVALID" && a.credentialId==="new-reader"));
  } finally { await f.close(); }
});

it("denies response data and subsequent queries if final auditing fails", async () => {
  let count=0;
  const f=await fixture({execute:async()=>{ count++;return {data:["PROTECTED_RESULT"]}; },audit:a=>{if(a.outcome==="SUCCESS")throw new Error("synthetic audit failure");}});
  try {
    const text=await (await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}))).text();
    assert.ok(text.includes("AUDIT_UNAVAILABLE"));assert.ok(!text.includes("PROTECTED_RESULT"));
    assert.equal((await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}))).status,503);
    assert.equal(count,1);
  } finally { await f.close(); }
});

it("admits before JSON parsing and rejects a third unfinished body without parsing it", async () => {
  let startCount=0;let ready:()=>void=()=>undefined;
  const twoBodies=new Promise<void>(resolve=>{ready=resolve;});
  const entries:OperationalAuditRecord[]=[];
  const f=await fixture({audit:a=>{entries.push(a);if(a.outcome==="STARTED" && ++startCount===2)ready();}});
  const sockets=[0,1].map(()=>{
    const req=httpRequest(f.url,{method:"POST",headers:{authorization:`Bearer ${secret}`,"content-type":"application/json","content-length":"100"}});
    req.on("error",()=>undefined);req.flushHeaders();return req;
  });
  try {
    await twoBodies;
    assert.equal((await request(f.url,"{")).status,503); // would be 400 if parser ran
    assert.ok(entries.some(a=>a.outcome==="BUSY"));assert.equal(f.calls(),0);
  } finally { sockets.forEach(req=>req.destroy());await f.close(); }
});
function requestWithHost(url:URL,host:string) {
  return new Promise<number>((resolve,reject) => {
    const req=httpRequest({hostname:"127.0.0.1",port:Number(url.port),path:"/mcp",method:"POST",headers:{host,authorization:`Bearer ${secret}`,"content-type":"application/json",accept:"application/json, text/event-stream"}},response => {
      response.resume(); response.on("end",() => resolve(response.statusCode ?? 0));
    });
    req.on("error",reject); req.end(rpc("tools/list"));
  });
}

it("SDK client initializes, lists exactly eleven read-only tools and calls a tool", async () => {
  const f=await fixture(); const client=new Client({name:"synthetic-reader",version:"1"});
  try {
    await client.connect(new StreamableHTTPClientTransport(f.url,{requestInit:{headers:{authorization:`Bearer ${secret}`}}}));
    const list=await client.listTools();
    assert.deepEqual(list.tools.map(t => t.name).sort(),["account_diagnostic","data_freshness","database_health","incident_summary","integration_timeline","job_trace","queue_health","resource_health","scheduler_health","system_health","top_sql"]);
    assert.ok(list.tools.every(t => t.annotations?.readOnlyHint === true));
    const result=await client.callTool({name:"system_health",arguments:{}});
    assert.ok(result.structuredContent && typeof result.structuredContent === "object" && "status" in result.structuredContent);
    assert.equal(result.structuredContent.status,"unknown"); assert.equal(f.calls(),1);
    assert.ok(f.audit.some(a => a.tool === "system_health" && a.filterDigest?.length === 64));
    assert.ok(!JSON.stringify(f.audit).includes(secret));
  } finally { await client.close(); await f.close(); }
});

it("SDK client calls all eleven tools with accepted schemas and rejects invalid nested arguments", async () => {
  const f=await fixture({execute:async (tool,input) => ({tool,input,status:"unknown"})});
  const client=new Client({name:"synthetic-reader",version:"1"});
  const range={from:"2026-11-05T12:00:00.000Z",to:"2026-11-06T12:00:00.000Z"};
  const cases:Array<{name:OperationalMcpTool;arguments:Record<string,unknown>}> = [
    {name:"system_health",arguments:{}},
    {name:"database_health",arguments:{}},
    {name:"top_sql",arguments:{sortBy:"calls",period:range,limit:10}},
    {name:"resource_health",arguments:{service:"orbmetrics-workers-heavy",period:range,limit:10}},
    {name:"incident_summary",arguments:{...range,marketplace:"MERCADO_LIVRE"}},
    {name:"data_freshness",arguments:{domain:"ads"}},
    {name:"queue_health",arguments:{queueName:"marketplace.orders.reconcile",period:range}},
    {name:"scheduler_health",arguments:{schedulerName:"scheduler.orders.reconcile",period:range}},
    {name:"account_diagnostic",arguments:{marketplaceAccountId:"synthetic-account-17"}},
    {name:"integration_timeline",arguments:{marketplaceAccountId:"synthetic-account-17",...range,limit:20,cursor:"synthetic-cursor"}},
    {name:"job_trace",arguments:{queueName:"marketplace.orders.reconcile",jobId:"synthetic-job-17",...range,limit:20}},
  ];
  try {
    await client.connect(new StreamableHTTPClientTransport(f.url,{requestInit:{headers:{authorization:`Bearer ${secret}`}}}));
    for (const input of cases) {
      const result=await client.callTool({name:input.name,arguments:input.arguments});
      assert.ok(result.structuredContent && typeof result.structuredContent === "object");
      assert.equal((result.structuredContent as {tool:string}).tool,input.name);
    }
    assert.deepEqual(f.executions.map(entry => entry.tool),cases.map(entry => entry.name));
    assert.deepEqual(f.executions.map(entry => entry.input),cases.map(entry => entry.arguments));
    await assert.rejects(client.callTool({name:"queue_health",arguments:{period:{from:"not-an-iso-date"}}}));
    await assert.rejects(client.callTool({name:"account_diagnostic",arguments:{userId:"synthetic-user",marketplaceAccountId:"synthetic-account"}}));
    assert.equal(f.calls(),11);
  } finally { await client.close(); await f.close(); }
});

it("denies missing/revoked credentials, browser origins, mutations and invalid inputs before data access", async () => {
  const f=await fixture();
  try {
    assert.equal((await request(f.url,rpc("tools/list"),secret,{authorization:""})).status,401);
    assert.equal((await request(f.url,rpc("tools/list"),"wrong")).status,401);
    assert.equal((await request(f.url,rpc("tools/list"),secret,{origin:"https://example.invalid"})).status,401);
    assert.equal(await requestWithHost(f.url,"localhost.attacker.invalid"),401);
    assert.equal(await requestWithHost(f.url,"127.0.0.1.attacker.invalid"),401);
    for(const params of [
      {name:"sql",arguments:{}},
      {name:"account_diagnostic",arguments:{}},
      {name:"account_diagnostic",arguments:{userId:"synthetic-user",marketplaceAccountId:"synthetic-account"}},
      {name:"system_health",arguments:{password:secret}},
      {name:"queue_health",arguments:{period:{from:"2026-11-01T00:00:00.000Z",to:"2026-11-02T00:00:00.000Z",where:{sql:secret}}}},
      {name:"integration_timeline",arguments:{marketplaceAccountId:"synthetic-account",limit:51}},
    ]) {
      const response=await request(f.url,rpc("tools/call",params));
      assert.equal(response.status,400); assert.ok(!(await response.text()).includes(secret));
    }
    assert.equal((await request(f.url,"[]")).status,400);
    assert.equal((await request(f.url,"{")).status,400);
    assert.equal(f.calls(),0);
    assert.equal((await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}))).status,200);
    const beforeMethods=f.calls();
    assert.equal((await fetch(f.url,{method:"GET",headers:{authorization:`Bearer ${secret}`} })).status,405);
    assert.equal((await fetch(f.url,{method:"DELETE",headers:{authorization:`Bearer ${secret}`} })).status,405);
    assert.equal(f.calls(),beforeMethods);
    assert.equal((await request(f.url,rpc("resources/write"))).status,400);
    assert.equal((await request(f.url,JSON.stringify({jsonrpc:"2.0",id:"x".repeat(65),method:"ping"}))).status,400);

    f.rotate();
    assert.equal((await request(f.url,rpc("tools/list"))).status,401);
    assert.equal((await request(f.url,rpc("tools/list"),rotatedSecret)).status,200);
    f.setCredential({id:"test-reader",secret});
    assert.equal((await request(f.url,rpc("tools/list"),rotatedSecret)).status,401);
    assert.equal((await request(f.url,rpc("tools/list"),secret)).status,200);
    assert.equal(f.calls(),1);
  } finally { await f.close(); }
});

it("rejects malformed JSON-RPC envelopes and non-string ids without dispatch or secret reflection", async () => {
  const f=await fixture();
  try {
    const invalidBodies = [
      JSON.stringify({jsonrpc:"2.0",id:1,method:42}),
      JSON.stringify({jsonrpc:"2.0",id:true,method:"ping"}),
      JSON.stringify({jsonrpc:"2.0",id:"contains spaces",method:"ping"}),
      JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"queue_health",arguments:{queueName:"marketplace.orders.reconcile",extra:{token:secret}}}}),
      JSON.stringify([{jsonrpc:"2.0",id:1,method:"ping"}]),
    ];
    for(const body of invalidBodies) {
      const response=await request(f.url,body);
      assert.equal(response.status,400);
      const text=await response.text();
      assert.equal(text.includes(secret),false);
    }
    const notification=await request(f.url,JSON.stringify({jsonrpc:"2.0",method:"ping"}));
    assert.ok(notification.status===200||notification.status===202);
    assert.equal(f.calls(),0);
    assert.equal(f.audit.filter(entry=>entry.outcome==="INVALID").length,invalidBodies.length);
  } finally { await f.close(); }
});

it("maps non-database unavailability to a safe audit code and preserves its diagnostic envelope", async () => {
  const f=await fixture({execute:async()=>({status:"unavailable",reason:"REDIS_NOT_CONFIGURED",data:[]})});
  try {
    const response=await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}));
    assert.equal(response.status,200);
    const body=await response.json();
    assert.equal(body.result.structuredContent.reason,"REDIS_NOT_CONFIGURED");
    assert.ok(f.audit.some(entry=>entry.tool==="system_health"&&entry.outcome==="FAILED"&&entry.errorCode==="OPERATIONAL_UNAVAILABLE"));
    assert.ok(!JSON.stringify(f.audit).includes(secret));
  } finally { await f.close(); }
});

it("caps body, rate and response sizes and sanitizes execution failures", async () => {
  const f=await fixture({execute:async () => { throw new Error(secret); }});
  try {
    const oversized=await request(f.url,JSON.stringify({padding:"x".repeat(17000),token:secret}));
    assert.equal(oversized.status,400);
    assert.ok(!(await oversized.text()).includes(secret));
    assert.equal(f.calls(),0);
    const malformed=await request(f.url,`{"token":"${secret}"`);
    assert.equal(malformed.status,400);
    assert.ok(!(await malformed.text()).includes(secret));
    assert.equal(f.calls(),0);
    const response=await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}));
    const text=await response.text(); assert.ok(text.includes("OPERATIONAL_QUERY_FAILED")); assert.ok(!text.includes(secret));
    for(let i=0;i<60;i++) await request(f.url,rpc("ping"));
    assert.equal((await request(f.url,rpc("ping"))).status,429);
  } finally { await f.close(); }
  const large=await fixture({execute:async () => ({data:"x".repeat(41000)})});
  try {
    const response=await request(large.url,rpc("tools/call",{name:"system_health",arguments:{}}));
    const text=await response.text();
    assert.ok(text.includes("OPERATIONAL_QUERY_FAILED"));
    assert.ok(!text.includes("x".repeat(100)));
    assert.ok(!text.includes("structuredContent"));
  }
  finally { await large.close(); }
});

it("resets the global per-process rate window using the injected clock", async () => {
  let now=Date.parse("2026-11-06T12:00:00.000Z");
  const f=await fixture({clock:() => now});
  try {
    for(let i=0;i<60;i++) assert.equal((await request(f.url,rpc("ping"))).status,200);
    const limited=await request(f.url,rpc("ping"));
    assert.equal(limited.status,429);
    assert.equal(limited.headers.get("retry-after"),"60");
    now+=60_000;
    assert.equal((await request(f.url,rpc("ping"))).status,200);
    assert.equal(f.calls(),0);
  } finally { await f.close(); }
});

it("bounds journal writes for unauthenticated bursts without spending the authenticated budget or blocking valid calls", async () => {
  let now=Date.parse("2026-11-06T12:00:00.000Z");
  const f=await fixture({clock:() => now});
  try {
    for(let i=0;i<200;i++) assert.equal((await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}),`wrong-${i}`)).status,401);
    const denied=() => f.audit.filter(a => a.outcome==="DENIED");
    assert.equal(denied().length,1,"one DENIED journal write per window");
    assert.equal(f.audit.length,1);
    assert.deepEqual({...denied()[0],observedAt:undefined},{observedAt:undefined,credentialId:null,tool:null,durationMs:0,outcome:"DENIED",resultCount:0});
    assert.equal(f.calls(),0);
    // The invalid burst did not consume the authenticated per-window budget.
    const valid=await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}));
    assert.equal(valid.status,200);
    assert.equal((await valid.json()).result.structuredContent.status,"unknown");
    assert.equal(f.calls(),1);
    assert.ok(f.audit.some(a => a.tool==="system_health" && a.outcome==="SUCCESS" && a.credentialId==="test-reader"));
    for(let i=0;i<59;i++) assert.equal((await request(f.url,rpc("ping"))).status,200);
    assert.equal((await request(f.url,rpc("ping"))).status,429);
    // Next window: one aggregate record carries the suppressed count of the previous window.
    now+=60_000;
    assert.equal((await request(f.url,rpc("ping"),"wrong")).status,401);
    assert.equal(denied().length,2);
    assert.equal(denied()[1].resultCount,199);
    assert.equal((await request(f.url,rpc("ping"),"wrong")).status,401);
    assert.equal(denied().length,2);
    const serialized=JSON.stringify(f.audit);
    assert.ok(!serialized.includes(secret)&&!serialized.includes("wrong-")&&!serialized.includes("Bearer"));
  } finally { await f.close(); }
});

it("fails closed when a denied-request audit write fails", async () => {
  let fail=true;
  const f=await fixture({audit:() => { if(fail) throw new Error("disk"); }});
  try {
    assert.equal((await request(f.url,rpc("ping"),"wrong")).status,401);
    fail=false;
    assert.equal((await request(f.url,rpc("ping"))).status,503);
    assert.equal(f.calls(),0);
  } finally { await f.close(); }
});

it("fails closed if auditing is unavailable and validates startup configuration", async () => {
  assert.throws(() => createOperationalHttpServer({version:"x",credential:()=>({id:"x",secret:"short"}),execute:async()=>({}),audit:()=>undefined}));
  assert.throws(() => createOperationalHttpServer({version:"x",credential:()=>({id:"invalid credential id",secret}),execute:async()=>({}),audit:()=>undefined}));
  assert.throws(() => createOperationalHttpServer({version:"x",credential:()=>({id:"reader",secret:""}),execute:async()=>({}),audit:()=>undefined}));
  assert.throws(() => createOperationalHttpServer({version:"x",timeoutMs:9,credential:()=>({id:"reader",secret}),execute:async()=>({}),audit:()=>undefined}));
  assert.throws(() => createOperationalHttpServer({version:"x",timeoutMs:5001,credential:()=>({id:"reader",secret}),execute:async()=>({}),audit:()=>undefined}));
  const f=await fixture({audit:() => { throw new Error(secret); }});
  try { assert.equal((await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}))).status,503); assert.equal(f.calls(),0); }
  finally { await f.close(); }
});

it("does not dispatch when audit admission fails before a tool executes", async () => {
  let auditCalls=0;
  const f=await fixture({audit:() => { auditCalls++; if(auditCalls===2) throw new Error("synthetic audit down"); }});
  try {
    const response=await request(f.url,rpc("tools/call",{name:"system_health",arguments:{}}));
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{error:"OPERATIONAL_UNAVAILABLE"});
    assert.equal(f.calls(),0);
  } finally { await f.close(); }
});

it("keeps raw filters and provider tokens out of responses and audit records", async () => {
  const accountMarker="synthetic-account-private-91";
  const cursorMarker="synthetic-cursor-private-92";
  const providerToken="synthetic-provider-token-93";
  const f=await fixture({execute:async () => { throw new Error(providerToken); }});
  try {
    const response=await request(f.url,rpc("tools/call",{name:"integration_timeline",arguments:{marketplaceAccountId:accountMarker,cursor:cursorMarker}}));
    const responseText=await response.text();
    const auditText=JSON.stringify(f.audit);
    assert.ok(responseText.includes("OPERATIONAL_QUERY_FAILED"));
    for(const marker of [accountMarker,cursorMarker,providerToken]) {
      assert.equal(responseText.includes(marker),false);
      assert.equal(auditText.includes(marker),false);
    }
    assert.ok(f.audit.some(entry => entry.filterDigest?.length===64 && entry.outcome==="FAILED"));
  } finally { await f.close(); }
});

it("caps concurrent queries at two and releases slots after success, rejection and late timeout work", async () => {
  const pending:Array<(value:Record<string,unknown>)=>void>=[];
  let signalTwoStarted!:()=>void;
  const twoStarted=new Promise<void>(resolve => { signalTwoStarted=resolve; });
  let executions=0;
  const f=await fixture({timeoutMs:100,execute:async () => {
    executions++;
    if(executions<=2) return new Promise<Record<string,unknown>>(resolve => {
      pending.push(resolve);
      if(pending.length===2) signalTwoStarted();
    });
    if(executions===4) throw new Error("synthetic-provider-token");
    return {status:"unknown",data:["synthetic-recovered"]};
  }});
  try {
    const body=rpc("tools/call",{name:"system_health",arguments:{}});
    const first=request(f.url,body);
    const second=request(f.url,body);
    await twoStarted;
    assert.equal((await request(f.url,body)).status,503);
    assert.equal(executions,2,"third request must not enter execute");
    const firstBody=await (await first).text();
    const secondBody=await (await second).text();
    assert.ok(firstBody.includes("OPERATIONAL_TIMEOUT"));
    assert.ok(secondBody.includes("OPERATIONAL_TIMEOUT"));
    assert.equal((await request(f.url,body)).status,503,"timed-out work still owns both database slots");

    pending.forEach(resolve => resolve({status:"late-complete"}));
    await new Promise<void>(resolve => setImmediate(resolve));
    const afterLate=await request(f.url,body);
    assert.equal(afterLate.status,200);
    assert.ok((await afterLate.text()).includes("synthetic-recovered"));

    const rejected=await request(f.url,body);
    assert.equal(rejected.status,200);
    assert.ok((await rejected.text()).includes("OPERATIONAL_QUERY_FAILED"));
    const afterReject=await request(f.url,body);
    assert.equal(afterReject.status,200);
    assert.ok((await afterReject.text()).includes("synthetic-recovered"));
    assert.equal(executions,5);
  } finally { pending.forEach(resolve => resolve({status:"test-cleanup"})); await f.close(); }
});

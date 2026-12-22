import * as assert from "node:assert/strict";
import { it } from "node:test";
import { OperationalTelemetryModule } from "@orbmetrics/core/operational-mcp/operational-telemetry.module";
import { OperationalTelemetryRuntime } from "@orbmetrics/core/operational-mcp/services/operational-telemetry-runtime.service";
import { OPERATIONAL_TELEMETRY_OPTIONS } from "@orbmetrics/core/operational-mcp/interfaces/operational-telemetry.options";

it("só habilita coletor com URL dedicada e role explícito", () => {
  const keys = ["WORKER_ROLE", "OPERATIONAL_TELEMETRY_ENABLED", "OPERATIONAL_TELEMETRY_DATABASE_URL", "OPERATIONAL_SQL_SAMPLING_ENABLED"] as const;
  const saved = keys.map(key => process.env[key]);
  try {
    process.env.OPERATIONAL_TELEMETRY_ENABLED = "true";
    delete process.env.OPERATIONAL_TELEMETRY_DATABASE_URL;
    assert.equal(OperationalTelemetryModule.forService("orbmetrics-api").providers, undefined);
    process.env.OPERATIONAL_TELEMETRY_DATABASE_URL = "postgres://synthetic";
    for (const role of ["all", "", "other"]) { process.env.WORKER_ROLE = role; assert.equal(OperationalTelemetryModule.forWorker().providers, undefined); }
    process.env.WORKER_ROLE = "heavy"; process.env.OPERATIONAL_SQL_SAMPLING_ENABLED = "true";
    const providers = OperationalTelemetryModule.forWorker().providers!;
    const config = providers.find(p => typeof p === "object" && p !== null && "provide" in p && p.provide === OPERATIONAL_TELEMETRY_OPTIONS) as { useValue: { service: string; sql: boolean } };
    assert.deepEqual(config.useValue, { service: "orbmetrics-workers-heavy", sql: false });
    process.env.WORKER_ROLE = "realtime";
    const realtime = OperationalTelemetryModule.forWorker().providers!.find(p => typeof p === "object" && p !== null && "provide" in p && p.provide === OPERATIONAL_TELEMETRY_OPTIONS) as { useValue: { service: string; sql: boolean } };
    assert.deepEqual(realtime.useValue, { service: "orbmetrics-workers-realtime", sql: true });
    process.env.OPERATIONAL_TELEMETRY_ENABLED = "false";
    assert.equal(OperationalTelemetryModule.forWorker().providers, undefined);
  } finally { keys.forEach((key, i) => { if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i]; }); }
});

it("respeita cadência SQL, impede concorrência e aguarda amostra ativa ao parar", async () => {
  let release!: () => void, resources = 0, sql = 0;
  const runtime = new OperationalTelemetryRuntime({ sampleOnce: async () => { resources++; if (resources === 1) await new Promise<void>(resolve => { release = resolve; }); return { status: "sampled" }; } } as never,
    { sampleOnce: async () => { sql++; return { status: "sampled" }; } } as never,
    { service: "orbmetrics-workers-realtime", sql: true });
  runtime.onModuleInit();
  await runtime.tick(new Date("2026-01-01T00:00:00Z"));
  assert.equal(resources, 1);
  let stopped = false; const stopping = runtime.onModuleDestroy().then(() => { stopped = true; });
  await Promise.resolve(); assert.equal(stopped, false); release(); await stopping;
  assert.equal(sql, 1); await runtime.tick(); assert.equal(resources, 1);
  let sqlCalls = 0;
  const next = new OperationalTelemetryRuntime({ sampleOnce: async () => ({ status: "sampled" }) } as never,
    { sampleOnce: async () => { sqlCalls++; return { status: "sampled" }; } } as never,
    { service: "orbmetrics-workers-realtime", sql: true });
  for (const ms of [0, 60000, 299999, 300000]) await next.tick(new Date(Date.UTC(2026,0,1) + ms));
  assert.equal(sqlCalls, 2); await next.onModuleDestroy();
});

it("falhas dos coletores não propagam detalhes e entrada inválida não coleta", async () => {
  const warnings: string[] = [];
  const runtime = new OperationalTelemetryRuntime({sampleOnce:async()=>({status:"unavailable"})} as never,{sampleOnce:async()=>({status:"unavailable"})} as never,{service:"orbmetrics-workers-realtime",sql:true});
  (runtime as unknown as {logger:{warn:(s:string)=>void}}).logger.warn = text => warnings.push(text);
  await runtime.tick(new Date(NaN)); assert.deepEqual(warnings,[]);
  await runtime.tick(new Date("2026-01-01T00:00:00Z"));
  assert.deepEqual(warnings,["Operational process sample unavailable","Operational SQL sample unavailable"]);
  const bad = new OperationalTelemetryRuntime({sampleOnce:async()=>{throw Error("synthetic-secret");}} as never,{} as never,{service:"orbmetrics-api",sql:false});
  const logged:string[]=[]; (bad as unknown as {logger:{warn:(s:string)=>void}}).logger.warn = text => logged.push(text);
  await bad.tick();assert.deepEqual(logged,["Operational telemetry sample unavailable"]);
  assert.throws(()=>OperationalTelemetryModule.forService("bad" as never),/Invalid/);
});

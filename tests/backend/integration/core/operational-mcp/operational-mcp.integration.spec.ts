import * as assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { Client as PgClient } from "pg";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { OPERATIONAL_READ_COLUMNS, OperationalReadOnlyDatabase } from "@orbmetrics/core/operational-mcp/repositories/read-only-database.repository";
import { IncidentFreshnessRepository } from "@orbmetrics/core/operational-mcp/repositories/incident-freshness.repository";
import { PrismaService } from "@orbmetrics/core/prisma/prisma.service";
import { startOperationalMcp } from "../../../../../apps/operational-mcp/src/main";

it("private MCP uses column-only PostgreSQL role, rejects writes/sensitive reads, cancels SQL and serves eleven tools", async () => {
  const configured=process.env.TEST_DATABASE_URL;
  if (!configured) throw new Error("TEST_DATABASE_URL is required for isolated integration tests");
  const url=new URL(configured);
  if (!["127.0.0.1","localhost"].includes(url.hostname)) throw new Error("This role fixture requires a local isolated PostgreSQL");
  const role=`mcp_test_${randomUUID().replace(/-/g,"")}`;
  const userId=`user-${role}`,companyId=`company-${role}`,accountId=`account-${role}`,jobId=`job-${role}`;
  const providerSecret="SYNTHETIC_PROVIDER_SECRET_NEVER_RETURN";
  const password=randomUUID().replace(/-/g,"");
  const admin=new PgClient({connectionString:configured,connectionTimeoutMillis:1000});
  await admin.connect();
  const envNames=["OPERATIONAL_MCP_DATABASE_URL","OPERATIONAL_MCP_PORT","OPERATIONAL_MCP_SECRET","OPERATIONAL_MCP_CREDENTIAL_ID","OPERATIONAL_MCP_AUDIT_PATH"];
  const previous=Object.fromEntries(envNames.map(name=>[name,process.env[name]]));
  const folder=mkdtempSync(join(tmpdir(),"orb-mcp-integration-"));
  let application:Awaited<ReturnType<typeof startOperationalMcp>>|undefined;
  let reader:OperationalReadOnlyDatabase|undefined;
  const client=new Client({name:"synthetic-local-reader",version:"1"});
  let created=false;
  try {
    await admin.query('INSERT INTO "User" (id,email,name,"updatedAt") VALUES ($1,$2,$3,CURRENT_TIMESTAMP)',[userId,`${role}@example.invalid`,"Synthetic private name"]);
    await admin.query('INSERT INTO "Company" (id,"userId",name,"normalizedName","updatedAt") VALUES ($1,$2,$3,$3,CURRENT_TIMESTAMP)',[companyId,userId,"Synthetic MCP"]);
    await admin.query('INSERT INTO "MarketplaceAccount" (id,"userId","companyId",marketplace,"externalId","accessToken","refreshToken","tokenExpiresAt","tokenStatus","updatedAt") VALUES ($1,$2,$3,\'MERCADO_LIVRE\',$4,$5,$5,CURRENT_TIMESTAMP,\'invalid\',CURRENT_TIMESTAMP)',[accountId,userId,companyId,role,providerSecret]);
    await admin.query('INSERT INTO "OperationalSyncFailure" (id,"dedupeKey","marketplaceAccountId",source,"queueName","resourceType","resourceId",classification,status,"jobId","lastErrorMessage","updatedAt") VALUES ($1,$1,$2,\'worker\',\'marketplace.onboarding.core\',\'synthetic\',$1,\'auth_terminal\',\'pending_manual\',$3,$4,CURRENT_TIMESTAMP)',[`failure-${role}`,accountId,jobId,providerSecret]);
    await admin.query('INSERT INTO "SyncEvent" (id,"marketplaceAccountId",source,"queueName","eventType",status,"jobId") VALUES ($1,$2,\'worker\',\'marketplace.onboarding.core\',\'job_failed\',\'failed\',$3)',[`sync-${role}`,accountId,jobId]);
    await admin.query('INSERT INTO "WorkerJobExecution" (id,"marketplaceAccountId","queueName","jobId","jobName",attempt,status,"startedAt","updatedAt") VALUES ($1,$2,\'marketplace.onboarding.core\',$3,\'synthetic\',1,\'failed\',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',[`execution-${role}`,accountId,jobId]);
    await admin.query(`CREATE ROLE "${role}" LOGIN PASSWORD '${password}'`);created=true;
    await admin.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    for (const [table,columns] of Object.entries(OPERATIONAL_READ_COLUMNS)) {
      await admin.query(`GRANT SELECT (${columns.map(c=>`"${c}"`).join(",")}) ON TABLE public."${table}" TO "${role}"`);
    }
    url.username=role;url.password=password;
    process.env.OPERATIONAL_MCP_DATABASE_URL=url.toString();
    reader=new OperationalReadOnlyDatabase();await reader.onModuleInit();
    await assert.rejects(reader.$executeRaw`DELETE FROM "SyncEvent" WHERE false`);
    await assert.rejects(reader.$queryRaw`SELECT "accessToken" FROM "MarketplaceAccount" LIMIT 1`);
    const started=Date.now();
    await assert.rejects(reader.$transaction(async tx=>{
      await tx.$executeRaw`SET LOCAL statement_timeout = '25ms'`;
      return tx.$queryRaw`SELECT pg_sleep(1)`;
    }));
    assert.ok(Date.now()-started<1000,"PostgreSQL must cancel the statement rather than merely abandon a JS promise");
    const snapshotRepository=new IncidentFreshnessRepository(reader as unknown as PrismaService);
    for(const domain of ["sales","items","visits","ads"] as const) await snapshotRepository.snapshotRows(domain,{marketplaceAccountId:accountId});
    await reader.$disconnect();reader=undefined;

    const reservation=createServer();
    await new Promise<void>(resolve=>reservation.listen(0,"127.0.0.1",resolve));
    const address=reservation.address();assert.ok(address && typeof address!=="string");
    const port=address.port;await new Promise<void>(resolve=>reservation.close(()=>resolve()));
    process.env.OPERATIONAL_MCP_PORT=String(port);
    process.env.OPERATIONAL_MCP_SECRET="synthetic-local-test-key-12345678901234567890";
    process.env.OPERATIONAL_MCP_CREDENTIAL_ID="synthetic-test";
    const auditPath=join(folder,"audit.jsonl");process.env.OPERATIONAL_MCP_AUDIT_PATH=auditPath;
    application=await startOperationalMcp();
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`),{
      requestInit:{headers:{authorization:`Bearer ${process.env.OPERATIONAL_MCP_SECRET}`}},
    }));
    assert.equal((await client.listTools()).tools.length,11);
    const inputs={database_health:{},top_sql:{},resource_health:{},incident_summary:{},data_freshness:{marketplaceAccountId:accountId},system_health:{},queue_health:{},scheduler_health:{},account_diagnostic:{marketplaceAccountId:accountId},
      integration_timeline:{marketplaceAccountId:accountId},job_trace:{queueName:"marketplace.onboarding.core",jobId}};
    for (const [name,args] of Object.entries(inputs)) {
      const result=await client.callTool({name,arguments:args});
      assert.ok(!result.isError,`${name} must reach the real core/repository`);
      const data=result.structuredContent;assert.ok(data && typeof data==="object" && "status" in data);
      if (name!=="top_sql" && name!=="resource_health") assert.notEqual(data.status,"unavailable",`${name} must have sufficient column grants`);
      else assert.ok(!JSON.stringify(data).includes("DATABASE_UNAVAILABLE"),`${name} must be unavailable because of missing telemetry, not missing grants`);
      assert.ok(!JSON.stringify(data).includes(providerSecret));
      assert.ok(!JSON.stringify(data).includes(`${role}@example.invalid`));
      if(name==="account_diagnostic") {
        assert.ok("data" in data && Array.isArray(data.data));
        assert.equal(data.data[0].tokenStatus,"invalid");
        assert.equal(data.data[0].latestOperationalFailure.classification,"auth_terminal");
      }
      if(name==="integration_timeline" || name==="job_trace") { assert.ok("data" in data && Array.isArray(data.data));assert.equal(data.data.length,3); }
    }
    const log=readFileSync(auditPath,"utf8");
    assert.ok(!log.includes(process.env.OPERATIONAL_MCP_SECRET));assert.ok(!log.includes(password));
    assert.equal(log.split("\n").filter(Boolean).map(line=>JSON.parse(line)).filter(e=>e.tool && e.outcome!=="STARTED").length,11);
    await client.close();await application.stop();application=undefined;
    // A broad table SELECT permission is rejected at startup, even without write privileges.
    await admin.query(`GRANT SELECT ON TABLE public."MarketplaceAccount" TO "${role}"`);
    reader=new OperationalReadOnlyDatabase();await assert.rejects(reader.onModuleInit(),/read-only database initialization failed/);
  } finally {
    await client.close().catch(()=>undefined);
    if (application) await application.stop();
    if (reader) await reader.$disconnect();
    for (const name of envNames) { if (previous[name]===undefined) delete process.env[name];else process.env[name]=previous[name]; }
    if (created) { await admin.query(`DROP OWNED BY "${role}"`);await admin.query(`DROP ROLE "${role}"`); }
    await admin.query('DELETE FROM "MarketplaceAccount" WHERE id=$1',[accountId]);
    await admin.query('DELETE FROM "Company" WHERE id=$1',[companyId]);
    await admin.query('DELETE FROM "User" WHERE id=$1',[userId]);
    await admin.end();rmSync(folder,{recursive:true,force:true});
  }
});

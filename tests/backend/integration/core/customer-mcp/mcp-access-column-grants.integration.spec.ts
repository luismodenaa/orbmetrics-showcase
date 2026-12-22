import * as assert from "node:assert/strict";
import { after, it } from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Client as PgClient } from "pg";
import { McpAccessRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-access.repository";
import { evaluateMcpEntitlement } from "@orbmetrics/core/customer-mcp/helpers/mcp-entitlement";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error("TEST_DATABASE_URL is required for isolated integration tests");
const parsedUrl = new URL(databaseUrl);
if (!["127.0.0.1", "localhost"].includes(parsedUrl.hostname)) {
  throw new Error("This restricted-role fixture requires an isolated local PostgreSQL");
}

const suffix = randomUUID().replace(/-/g, "");
const role = `customer_mcp_column_${suffix}`;
const password = randomUUID().replace(/-/g, "");
const ownerId = `customer-mcp-${suffix}`;
const firstConnected = new Date("2026-11-10T12:00:00.000Z");
const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 2 }) });
const adminSql = new PgClient({ connectionString: databaseUrl, connectionTimeoutMillis: 1000 });
let restricted: PrismaClient | undefined;
let restrictedSql: PgClient | undefined;
let roleCreated = false;

after(async () => {
  if (restricted) await restricted.$disconnect();
  if (restrictedSql) await restrictedSql.end();
  await admin.user.deleteMany({ where: { id: ownerId } });
  if (roleCreated) {
    await adminSql.query(`DROP OWNED BY "${role}"`);
    await adminSql.query(`DROP ROLE "${role}"`);
  }
  await adminSql.end();
  await admin.$disconnect();
});

it("customer MCP role needs only the documented first-connection column to resolve Free access", async () => {
  await adminSql.connect();
  await admin.user.create({
    data: {
      id: ownerId,
      email: `${ownerId}@integration.test`,
      normalizedEmail: `${ownerId}@integration.test`,
      name: "Synthetic customer MCP owner",
      subscription: {
        create: {
          plan: "START",
          status: "EXPIRED",
          trialEndsAt: new Date("2026-11-01T00:00:00.000Z"),
          pricingTermsVersion: "V2",
          freePlanEligible: true,
          firstMarketplaceConnectedAt: firstConnected,
        },
      },
    },
  });
  await adminSql.query(`CREATE ROLE "${role}" LOGIN PASSWORD '${password}'`);
  roleCreated = true;
  await adminSql.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
  await adminSql.query(`GRANT SELECT ("id", "userId", "plan", "status", "trialEndsAt", "accessEndsAt", "pricingTermsVersion", "freePlanEligible") ON TABLE public."UserSubscription" TO "${role}"`);
  await adminSql.query(`GRANT SELECT ("id", "userId", "plan", "endsAt", "revokedAt") ON TABLE public."BillingManualAccess" TO "${role}"`);

  const roleUrl = new URL(databaseUrl);
  roleUrl.username = role;
  roleUrl.password = password;
  restrictedSql = new PgClient({ connectionString: roleUrl.toString(), connectionTimeoutMillis: 1000 });
  await restrictedSql.connect();
  restricted = new PrismaClient({ adapter: new PrismaPg({ connectionString: roleUrl.toString(), max: 1 }) });
  const repository = new McpAccessRepository(restricted as never);
  await assert.rejects(repository.findSubscription(ownerId), /permission denied/i);
  await assert.rejects(
    restrictedSql.query('SELECT "firstMarketplaceConnectedAt" FROM public."UserSubscription" WHERE "userId" = $1', [ownerId]),
    /permission denied/i,
  );

  await adminSql.query(`GRANT SELECT ("firstMarketplaceConnectedAt") ON TABLE public."UserSubscription" TO "${role}"`);
  assert.equal(
    (await restrictedSql.query('SELECT "firstMarketplaceConnectedAt" FROM public."UserSubscription" WHERE "userId" = $1', [ownerId])).rows[0].firstMarketplaceConnectedAt.toISOString(),
    firstConnected.toISOString(),
  );

  const subscription = await repository.findSubscription(ownerId);
  assert.equal(subscription?.firstMarketplaceConnectedAt?.toISOString(), firstConnected.toISOString());
  assert.deepEqual(
    evaluateMcpEntitlement(subscription, new Date("2026-11-12T12:00:00.000Z"), {
      freePlanAvailable: true,
      orderUsage: { used: 50, ready: true },
    }),
    { eligible: true, plan: "FREE", source: "FREE", endsAt: null },
  );
});

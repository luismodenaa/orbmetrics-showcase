import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BillingPlan, SubscriptionStatus } from "@prisma/client";
import { generateMcpToken } from "@orbmetrics/core/customer-mcp/helpers/mcp-token";
import { McpAuthorizationError } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-authorization.service";
import { McpAuthorizationService } from "@orbmetrics/core/customer-mcp/services/mcp-authorization.service";
import { McpConnectionService } from "@orbmetrics/core/customer-mcp/services/mcp-connection.service";
import {
  account,
  FakeAccessRepository,
  FakeConnectionRepository,
  FUTURE,
  NOW,
  ownerIdentity,
  proSubscription,
} from "./fakes";

const owner = { userId: "owner-1", ownerId: "owner-1", isMember: false, permissions: null, ownerName: null };

const freeSubscription = () =>
  proSubscription({
    plan: BillingPlan.START,
    status: SubscriptionStatus.EXPIRED,
    accessEndsAt: null,
    pricingTermsVersion: "V2",
    freePlanEligible: true,
  });

async function setup(subscription = freeSubscription()) {
  const connections = new FakeConnectionRepository();
  const access = new FakeAccessRepository();
  access.subscriptions.set("owner-1", subscription);
  access.identities.set("owner-1", ownerIdentity("owner-1"));
  access.accounts.set("owner-1", [account("acc-1")]);
  const generated = generateMcpToken();
  const record = await connections.create({
    ownerId: "owner-1",
    userId: "owner-1",
    name: "Cliente",
    publicId: generated.publicId,
    tokenHash: generated.tokenHash,
    expiresAt: FUTURE,
    accountIds: ["acc-1"],
  });
  return {
    connections,
    access,
    record,
    token: generated.token,
    authorization: new McpAuthorizationService(connections, access),
    management: new McpConnectionService(connections, access),
  };
}

describe("customer MCP | cota mensal de pedidos", () => {
  it("uma conta antiga com trial encerrado é autorizada pelo Free após a ativação", async () => {
    const { authorization, access, token } = await setup(proSubscription({
      status: SubscriptionStatus.EXPIRED,
      accessEndsAt: null,
    }));
    access.freePlanAvailable = true;
    access.orderUsage.set("owner-1", { used: 50, ready: true });
    const context = await authorization.authorize(token, { screens: [] }, NOW);
    assert.deepEqual(context.entitlement, { plan: "FREE", source: "FREE" });
    assert.equal(access.calls.includes("order-usage:owner-1:2026-11"), true);
  });

  it("o Free dentro da cota (50) é autorizado e a medição lida é a do owner no mês de São Paulo", async () => {
    const { authorization, access, token } = await setup();
    access.orderUsage.set("owner-1", { used: 50, ready: true });
    const context = await authorization.authorize(token, { screens: [] }, NOW);
    assert.deepEqual(context.entitlement, { plan: "FREE", source: "FREE" });
    assert.equal(access.calls.includes("order-usage:owner-1:2026-11"), true);
  });

  it("acima da cota (51) o MCP nega as consultas como as demais telas do produto", async () => {
    const { authorization, access, token } = await setup();
    access.orderUsage.set("owner-1", { used: 51, ready: true });
    await assert.rejects(authorization.authorize(token, { screens: [] }, NOW), (error: unknown) => {
      assert.ok(error instanceof McpAuthorizationError);
      assert.equal(error.code, "PLAN_REQUIRED");
      return true;
    });
  });

  it("medição ainda não pronta nega como indisponibilidade transitória (não é plano nem cota), e o legado nem consulta as tabelas de cota", async () => {
    const notReady = await setup();
    notReady.access.orderUsage.set("owner-1", { used: 9999, ready: false });
    await assert.rejects(notReady.authorization.authorize(notReady.token, { screens: [] }, NOW), (error: unknown) => {
      assert.ok(error instanceof McpAuthorizationError);
      assert.equal(error.code, "UNAVAILABLE");
      return true;
    });
    const overview = await notReady.management.overview(owner, NOW);
    assert.equal(overview.eligible, false);
    assert.equal(overview.ineligibleReason, "ORDER_QUOTA_UNAVAILABLE");
    await assert.rejects(
      notReady.management.create(owner, { name: "Novo", expiresInDays: 30, accountIds: ["acc-1"], consent: true }, NOW),
      (error: { getResponse(): { code: string }; getStatus(): number }) => {
        assert.equal(error.getResponse().code, "MCP_ORDER_QUOTA_UNAVAILABLE");
        assert.equal(error.getStatus(), 503);
        return true;
      },
    );
    // A revogação continua permitida enquanto a medição não está pronta.
    await notReady.management.revoke(owner, notReady.record.id, NOW);

    const legacy = await setup(proSubscription());
    await legacy.authorization.authorize(legacy.token, { screens: [] }, NOW);
    assert.equal(legacy.access.calls.some((call) => call.startsWith("order-usage")), false);
  });

  it("a visão geral mostra o motivo da cota e a criação de conexão é negada com código próprio", async () => {
    const { management, access } = await setup();
    access.orderUsage.set("owner-1", { used: 51, ready: true });
    const overview = await management.overview(owner, NOW);
    assert.equal(overview.eligible, false);
    assert.equal(overview.ineligibleReason, "ORDER_QUOTA_EXCEEDED");
    assert.equal(overview.entitlement, null);
    await assert.rejects(
      management.create(owner, { name: "Novo", expiresInDays: 30, accountIds: ["acc-1"], consent: true }, NOW),
      (error: { getResponse(): { code: string }; getStatus(): number }) => {
        assert.equal(error.getResponse().code, "MCP_ORDER_QUOTA_EXCEEDED");
        assert.equal(error.getStatus(), 403);
        return true;
      },
    );
  });

  it("a revogação da credencial continua permitida com a cota excedida", async () => {
    const { management, access, connections, record } = await setup();
    access.orderUsage.set("owner-1", { used: 500, ready: true });
    await management.revoke(owner, record.id, NOW);
    assert.equal(connections.records.find((item) => item.id === record.id)?.revokedAt instanceof Date, true);
  });
});

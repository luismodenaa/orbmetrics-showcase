import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BillingRepository } from "@orbmetrics/core/billing/billing.repository";
import { McpAccessRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-access.repository";

const at = new Date("2026-11-11T15:00:00.000Z");

function repositoryWith(activationCount: number) {
  const calls: Array<[string, any]> = [];
  const model = {
    upsert: async (args: any) => { calls.push(["upsert", args]); return {}; },
    updateMany: async (args: any) => { calls.push(["updateMany", args]); return { count: activationCount }; },
    findUniqueOrThrow: async (args: any) => {
      calls.push(["findUniqueOrThrow", args]);
      return { id: "orbmetrics", plansV2ActivatedAt: at };
    },
  };
  const prisma = {
    $transaction: async (operation: any) => operation({ billingConfiguration: model }),
  };
  return { repository: new BillingRepository(prisma as never), calls };
}

describe("BillingRepository | ativação dos termos v2", () => {
  it("grava a data uma única vez, só quando ainda não existe, sem tocar assinaturas", async () => {
    const { repository, calls } = repositoryWith(1);
    const result = await repository.activatePlansV2({ activatedAt: at });
    assert.equal(result.activatedNow, true);
    assert.deepEqual(calls.map(([name]) => name), ["upsert", "updateMany", "findUniqueOrThrow"]);
    assert.deepEqual(calls[1][1], {
      where: { id: "orbmetrics", plansV2ActivatedAt: null },
      data: { plansV2ActivatedAt: at },
    });
    assert.deepEqual(calls[0][1].update, {});
  });

  it("chamada repetida ou concorrente não altera a data já gravada", async () => {
    const { repository } = repositoryWith(0);
    const result = await repository.activatePlansV2({ activatedAt: new Date("2030-01-01T00:00:00.000Z") });
    assert.equal(result.activatedNow, false);
    assert.equal(result.configuration.plansV2ActivatedAt, at);
  });
});

describe("BillingRepository | data de criação do usuário", () => {
  it("devolve createdAt do usuário ou nulo quando ele não existe", async () => {
    const created = new Date("2026-09-01T00:00:00.000Z");
    const prisma = { user: { findUnique: async ({ where }: any) => (where.id === "user-1" ? { createdAt: created } : null) } };
    const repository = new BillingRepository(prisma as never);
    assert.equal(await repository.findUserCreatedAt("user-1"), created);
    assert.equal(await repository.findUserCreatedAt("ausente"), null);
  });

  it("ensureTrial grava a elegibilidade só na criação e nunca a altera no update", async () => {
    let args: any;
    const prisma = { userSubscription: { upsert: async (input: any) => { args = input; return {}; } } };
    await new BillingRepository(prisma as never).ensureTrial({
      userId: "user-1", plan: "PRO" as never, billingInterval: "MONTHLY" as never, trialStartedAt: at, trialEndsAt: at,
      pricingTermsVersion: "V2", freePlanEligible: true,
    });
    assert.equal(args.create.freePlanEligible, true);
    assert.equal("freePlanEligible" in args.update, false);
    assert.equal("pricingTermsVersion" in args.update, false);
  });
});

describe("McpAccessRepository | fatos da assinatura", () => {
  it("lê a versão dos termos junto com o restante do entitlement", async () => {
    let args: any;
    const prisma = { userSubscription: { findUnique: async (input: any) => { args = input; return null; } } };
    await new McpAccessRepository(prisma as never).findSubscription("owner-1");
    assert.equal(args.where.userId, "owner-1");
    assert.equal(args.select.pricingTermsVersion, true);
    assert.equal(args.select.manualAccess.select.revokedAt, true);
  });
});

describe("McpAccessRepository | medição de pedidos (somente leitura)", () => {
  it("lê o contador do owner e a prontidão da competência", async () => {
    const calls: any[] = [];
    const prisma = {
      orderQuotaUsage: { findUnique: async (input: any) => { calls.push(["usage", input]); return { countedOrders: 42 }; } },
      orderQuotaBackfill: { findFirst: async (input: any) => { calls.push(["backfill", input]); return { periodKey: "2026-11" }; } },
    };
    const result = await new McpAccessRepository(prisma as never).findOrderUsage("owner-1", "2026-11");
    assert.deepEqual(result, { used: 42, ready: true });
    assert.deepEqual(calls[0][1].where, { ownerId_periodKey: { ownerId: "owner-1", periodKey: "2026-11" } });
    assert.deepEqual(calls[1][1].where, { status: "COMPLETED", periodKey: { lte: "2026-11" } });
  });

  it("sem linha de contador a medição é 0 e sem competência pronta não está pronta", async () => {
    const prisma = {
      orderQuotaUsage: { findUnique: async () => null },
      orderQuotaBackfill: { findFirst: async () => null },
    };
    assert.deepEqual(await new McpAccessRepository(prisma as never).findOrderUsage("owner-1", "2026-11"), { used: 0, ready: false });
  });
});

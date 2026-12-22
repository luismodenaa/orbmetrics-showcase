import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MarketplaceAccountService } from "@orbmetrics/core/marketplace-accounts/marketplace-account.service";

const account = {
  id: "account-1", userId: "user-1", companyId: "company-1", marketplace: "MERCADO_LIVRE",
  externalId: "seller-1", sellerName: "Loja", isActive: true, actionRequiredReason: null,
  reputationLastSyncedAt: null,
};

function createHarness(options: {
  user?: unknown;
  existing?: unknown;
  sellerError?: unknown;
  accounts?: Record<string, any>[];
  reputationErrorId?: string;
  reputation?: Record<string, unknown> | null;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const users = { findById: async () => options.user === undefined ? { id: "user-1" } : options.user };
  const integration = {
    exchangeCodeForTokens: async (...args: unknown[]) => {
      calls.push({ target: "integration", method: "exchangeCodeForTokens", args });
      return { accessToken: "access", refreshToken: "refresh", expiresIn: 3600, externalUserId: "seller-1" };
    },
    getSellerInfo: async (...args: unknown[]) => {
      calls.push({ target: "integration", method: "getSellerInfo", args });
      if (options.sellerError || (options.reputationErrorId && args[1] === options.reputationErrorId)) {
        throw options.sellerError ?? new Error("provider");
      }
      return { nickname: "Loja", reputation: options.reputation === undefined ? {
        level: "green", powerSellerStatus: "platinum", positiveRatings: 0.9,
        negativeRatings: 0.05, neutralRatings: 0.05, claimsRate: 0.01,
        delayedHandlingTimeRate: 0.02, cancellationsRate: 0.03,
        totalTransactions: 100, completedTransactions: 90, salesCompleted60d: 30,
      } : options.reputation };
    },
    getValidToken: async (...args: unknown[]) => {
      calls.push({ target: "integration", method: "getValidToken", args });
      return "valid-token";
    },
  };
  const accounts = options.accounts ?? [account];
  const repository = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ target: "repository", method, args });
      if (method === "findById") return accounts.find((entry) => entry.id === args[0]) ?? null;
      if (method === "findByUserMarketplaceExternalId") return options.existing ?? null;
      if (method === "findAllActiveAccounts" || method === "findAllByUserId" || method === "findAllByUserIdAndMarketplace") return accounts;
      if (method === "findSyncStatusByUserId") return accounts;
      if (method === "create") return { ...account, id: "created" };
      if (method === "update") return { ...account, id: args[0], ...(args[1] as object) };
      if (method === "updateTaxConfiguration") return { ...account, ...(args[1] as object) };
      if (method === "reconcileBillingAccess") return { suspended: 1 };
      return { id: args[0] ?? "account-1" };
    },
  });
  const company = { resolveForConnection: async () => ({ id: "company-1" }) };
  const scope = { resolveWithAccounts: async () => ({ accounts }) };
  const service = new MarketplaceAccountService(
    users as never,
    { resolve: () => integration } as never,
    repository as never,
    company as never,
    scope as never,
  );
  return { calls, service };
}

describe("MarketplaceAccountService", () => {
  it("delega leituras e atualizações operacionais", async () => {
    const { calls, service } = createHarness();
    await service.findById("account-1");
    await service.findByUserIdAndMarketplace("user-1", "MERCADO_LIVRE");
    await service.findAllByUserId("user-1");
    await service.findAllByUserIdAndMarketplace("user-1", "MERCADO_LIVRE");
    await service.findAllWithHealthCheck("user-1");
    await service.updateSyncStatus("account-1", "running");
    await service.updateSyncProgress("account-1", 50);
    await service.updateAdvertiserId("account-1", "advertiser", "MLB", true);
    assert.equal(calls.filter((call) => call.target === "repository").length, 8);
  });

  it("cria conexão nova com seller e reputação", async () => {
    const { calls, service } = createHarness();
    const result = await service.connectMarketplace(
      "user-1", "MERCADO_LIVRE", "code", "verifier", { redirectUri: "https://callback" } as never, "company-1",
    );
    assert.equal(result.isNew, true);
    assert.equal(result.marketplaceAccount.id, "created");
    const create = calls.find((call) => call.method === "create")!.args[0] as any;
    assert.equal(create.companyId, "company-1");
    assert.equal(create.sellerName, "Loja");
    assert.equal(calls.some((call) => call.method === "updateReputation"), true);
  });

  it("reativa conexão existente e tolera falha ao obter seller", async () => {
    const { calls, service } = createHarness({ existing: account, sellerError: new Error("provider") });
    const result = await service.connectMarketplace("user-1", "MERCADO_LIVRE", "code", "verifier");
    assert.equal(result.isNew, false);
    const update = calls.find((call) => call.method === "update")!.args[1] as any;
    assert.equal(update.isActive, true);
    assert.equal(update.billingSuspendedAt, null);
    assert.equal(update.sellerName, undefined);
    assert.equal(calls.some((call) => call.method === "updateReputation"), false);
    await assert.rejects(createHarness({ user: null }).service.connectMarketplace("missing", "MERCADO_LIVRE", "c", "v"),
      (error) => (error as any).getStatus?.() === 404);
  });

  it("desconecta somente conta do usuário", async () => {
    const { calls, service } = createHarness();
    await service.disconnectMarketplace("other", "account-1");
    assert.equal(calls.some((call) => call.method === "update"), false);
    await service.disconnectMarketplace("user-1", "account-1");
    const update = calls.find((call) => call.method === "update")!.args[1] as any;
    assert.deepEqual(update, { isActive: false, billingSuspendedAt: null });
  });

  it("persiste configuração tributária simples e detalhada com vigência", async () => {
    const simple = createHarness();
    const result = await simple.service.updateTaxConfiguration("user-1", "account-1", {
      taxRegime: "SIMPLES_NACIONAL", taxRatePercent: 6, taxConfigNotes: " ",
    } as never);
    assert.equal((result as any).taxIrpjPercent, null);
    const detailed = createHarness();
    await detailed.service.updateTaxConfiguration("user-1", "account-1", {
      taxRegime: "LUCRO_REAL", taxRatePercent: 15, taxConfigNotes: " Nota ",
      taxIrpjPercent: 5, taxCsllPercent: 4, taxPisPercent: 1,
      taxCofinsPercent: 2, taxIcmsPercent: 3, taxIssPercent: 4,
    } as never);
    const args = detailed.calls.find((call) => call.method === "updateTaxConfiguration")!.args as any[];
    assert.equal(args[1].taxConfigNotes, "Nota");
    assert.equal(args[2].effectiveFrom, args[1].taxConfiguredAt);
    await assert.rejects(createHarness().service.updateTaxConfiguration("other", "account-1", {} as never),
      (error) => (error as any).getStatus?.() === 404);
  });

  it("traduz todos os estados de onboarding", async () => {
    const rows = [
      { ...account, id: "a", syncStatus: "pending", onboardingCurrentPhase: null, onboardingStatus: null },
      { ...account, id: "b", syncStatus: "completed", onboardingCurrentPhase: "history", onboardingStatus: "completed" },
      { ...account, id: "c", syncStatus: "completed", onboardingCurrentPhase: "history", onboardingStatus: "running" },
      { ...account, id: "d", syncStatus: "completed", onboardingCurrentPhase: null, onboardingStatus: null },
      { ...account, id: "e", sellerName: undefined, syncStatus: "failed", onboardingCurrentPhase: null, onboardingStatus: null },
    ];
    const { service } = createHarness({ accounts: rows });
    assert.deepEqual((await service.getSyncStatusByUserId("user-1")).map((row) => row.onboardingState), [
      "not_started", "history_done", "history_in_progress", "core_ready", "not_started",
    ]);
  });

  it("atualiza reputação apenas para contas elegíveis", async () => {
    const accounts = [
      account,
      { ...account, id: "inactive", isActive: false },
      { ...account, id: "action", actionRequiredReason: "reauth" },
    ];
    const { calls, service } = createHarness({ accounts });
    await service.refreshReputation("missing");
    await service.refreshReputation("inactive");
    await service.refreshReputation("action");
    await service.refreshReputation("account-1");
    assert.equal(calls.filter((call) => call.method === "getValidToken").length, 1);
    const reputation = calls.find((call) => call.method === "updateReputation")!.args[1] as any;
    assert.equal(reputation.reputationTotalSales, 100);
  });

  it("contabiliza refresh em lote, expõe reputação e reconcilia billing", async () => {
    const accounts = [
      { ...account, reputationLastSyncedAt: new Date("2026-08-21T12:00:00.000Z"), reputationLevelId: "green" },
      { ...account, id: "failed" },
      { ...account, id: "skip", actionRequiredReason: "reauth" },
    ];
    const { service } = createHarness({ accounts, reputationErrorId: "failed" });
    assert.deepEqual(await service.refreshReputationForAllActive(), { refreshed: 1, failed: 1 });
    const rows = await service.getReputationByUserId("user-1", "company-1", "MERCADO_LIVRE", "account-1");
    assert.equal(rows[0].reputation!.levelId, "green");
    assert.equal(rows[1].reputation, null);
    assert.deepEqual(await service.reconcileBillingAccess({ now: new Date(), freePlanAvailable: false }), { suspended: 1 });
  });

  it("normaliza reputação parcial e defaults tributários detalhados", async () => {
    const connection = createHarness({ reputation: {} });
    await connection.service.connectMarketplace("user-1", "MERCADO_LIVRE", "code", "verifier");
    const reputation = connection.calls.find((call) => call.method === "updateReputation")!.args[1] as Record<string, unknown>;
    assert.deepEqual(reputation, {
      reputationLevelId: null,
      reputationPowerSeller: null,
      reputationPositiveRate: null,
      reputationNegativeRate: null,
      reputationNeutralRate: null,
      reputationClaimsRate: null,
      reputationDelayedRate: null,
      reputationCancellationsRate: null,
      reputationTotalSales: null,
      reputationCompletedSales: null,
      reputationSales60d: null,
    });

    const tax = createHarness();
    await tax.service.updateTaxConfiguration("user-1", "account-1", {
      taxRegime: "LUCRO_PRESUMIDO", taxRatePercent: 10,
    } as never);
    const taxData = tax.calls.find((call) => call.method === "updateTaxConfiguration")!.args[1] as Record<string, unknown>;
    for (const key of ["taxIrpjPercent", "taxCsllPercent", "taxPisPercent", "taxCofinsPercent", "taxIcmsPercent", "taxIssPercent"])
      assert.equal(taxData[key], 0);

    const syncedAt = new Date("2026-08-21T00:00:00Z");
    const row = (connection.service as any).toReputationRow({
      ...account, sellerName: null, reputationLastSyncedAt: syncedAt,
    });
    assert.equal(row.sellerName, null);
    assert.deepEqual(row.reputation, {
      levelId: null, powerSellerStatus: null, positiveRate: null,
      negativeRate: null, neutralRate: null, claimsRate: null,
      delayedHandlingTimeRate: null, cancellationsRate: null,
      totalSales: null, completedSales: null, sales60d: null,
      lastSyncedAt: "2026-08-21T00:00:00.000Z",
    });

    const missingSyncedAt = (connection.service as any).toReputationRow({
      ...account,
      reputationLastSyncedAt: undefined,
    });
    assert.equal(missingSyncedAt.reputation.lastSyncedAt, null);
  });

  it("persiste defaults ao atualizar reputação ausente", async () => {
    const { calls, service } = createHarness({ reputation: {} });

    await service.refreshReputation("account-1");

    const reputation = calls.find(
      (call) => call.method === "updateReputation",
    )!.args[1] as Record<string, unknown>;
    for (const value of Object.values(reputation)) {
      assert.equal(value, null);
    }
  });

  it("atualiza conta existente com seller e reputação e registra falha não Error", async () => {
    const existing = createHarness({ existing: account });
    const result = await existing.service.connectMarketplace("user-1", "MERCADO_LIVRE", "code", "verifier");
    assert.equal(result.isNew, false);
    assert.equal((existing.calls.find((call) => call.method === "update")!.args[1] as any).sellerName, "Loja");
    assert.equal(existing.calls.some((call) => call.method === "updateReputation"), true);

    const accounts = [{ ...account, id: "failed" }];
    const harness = createHarness({ accounts, reputationErrorId: "failed" });
    assert.deepEqual(await harness.service.refreshReputationForAllActive(), { refreshed: 0, failed: 1 });

    const primitiveFailure = createHarness({
      accounts: [{ ...account, id: "primitive" }],
      sellerError: "provider unavailable",
    });
    assert.deepEqual(
      await primitiveFailure.service.refreshReputationForAllActive(),
      { refreshed: 0, failed: 1 },
    );
  });
});

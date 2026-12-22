import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace, MarketplaceAccountActionRequiredReason } from "@prisma/client";
import { MarketplaceAccountRepository } from "@orbmetrics/core/marketplace-accounts/marketplace-account.repository";

const now = new Date("2026-08-21T12:00:00.000Z");

describe("MarketplaceAccountRepository", () => {
  it("delega consultas, escritas e claims atômicos", async () => {
    const calls: any[] = []; let count = 1;
    const model = {
      findUnique: async (args: any) => { calls.push(["findUnique", args]); return { id: "account" }; },
      findUniqueOrThrow: async (args: any) => { calls.push(["findUniqueOrThrow", args]); return { id: "account" }; },
      findFirst: async (args: any) => { calls.push(["findFirst", args]); return { id: "account" }; },
      findMany: async (args: any) => { calls.push(["findMany", args]); return [{ id: "account" }]; },
      create: async (args: any) => { calls.push(["create", args]); return args.data; },
      update: async (args: any) => { calls.push(["update", args]); return args.data; },
      updateMany: async (args: any) => { calls.push(["updateMany", args]); return { count }; },
    };
    const repository = new MarketplaceAccountRepository({ marketplaceAccount: model, marketplaceAccountTaxHistory: model } as never);
    await repository.findById("a"); await repository.findByUserIdAndMarketplace("u", Marketplace.SHOPEE);
    await repository.findAllByUserId("u"); await repository.findAllByScope("u"); await repository.findAllByScope("u", "c", Marketplace.SHOPEE);
    await repository.findAllByUserIdAndMarketplace("u", Marketplace.SHOPEE);
    await repository.findByUserMarketplaceExternalId("u", Marketplace.SHOPEE, "s"); await repository.findByExternalId("s", Marketplace.SHOPEE); await repository.findAllByExternalId("s", Marketplace.SHOPEE);
    await repository.create({ id: "a" } as never); await repository.update("a", { sellerName: "N" });
    assert.equal(await repository.tryClaimTokenRefresh("a", "r"), true); count = 0; assert.equal(await repository.tryClaimTokenRefresh("a", "r"), false);
    count = 1; assert.equal(await repository.releaseStaleTokenRefreshClaim("a", "r", now), true); count = 0; assert.equal(await repository.releaseStaleTokenRefreshClaim("a", "r", now), false);
    count = 2; assert.equal(await repository.resetStuckTokenRefreshes(now), 2);
    await repository.findActiveExpiringBefore(now);
    await repository.updateTaxConfiguration("a", { taxRatePercent: 10 } as never, { marketplaceAccountId: "a", taxRatePercent: 10, effectiveFrom: now } as never);
    assert.deepEqual(await repository.findTaxHistoriesByAccountIds([]), []); assert.equal((await repository.findTaxHistoriesByAccountIds(["a"])).length, 1);
    assert.equal(calls.length > 15, true);
  });

  it("mapeia status de sync e executa operações especializadas", async () => {
    const writes: any[] = [];
    let syncRows: any[] = [
      { id: "eligible", marketplace: Marketplace.SHOPEE, externalId: "s", sellerName: undefined, syncStatus: "pending", syncProgress: 0, lastSyncAt: null, isActive: true, actionRequiredReason: null, actionRequiredAt: null, taxConfiguredAt: null, onboardingState: { currentPhase: "items", status: "running" } },
      { id: "inactive", marketplace: Marketplace.SHOPEE, externalId: "s2", sellerName: "N", syncStatus: "completed", syncProgress: 100, lastSyncAt: now, isActive: false, actionRequiredReason: null, actionRequiredAt: null, taxConfiguredAt: now, onboardingState: null },
    ];
    const model = {
      findMany: async (args: any) => { writes.push(["findMany", args]); return syncRows; },
      update: async (args: any) => { writes.push(["update", args]); return args.data; },
      updateMany: async (args: any) => { writes.push(["updateMany", args]); return { count: 1 }; },
      findUniqueOrThrow: async () => ({ id: "account" }),
    };
    const prisma = { marketplaceAccount: model, $transaction: async (operation: any) => operation({ marketplaceAccount: model }) };
    const repository = new MarketplaceAccountRepository(prisma as never);
    const statuses = await repository.findSyncStatusByUserId("u");
    assert.equal(statuses[0]?.requiresTaxConfiguration, true); assert.equal(statuses[0]?.onboardingPhase, "items"); assert.equal(statuses[1]?.onboardingPhase, null);
    await repository.updateSyncStatus("a", "pending"); await repository.updateSyncStatus("a", "completed", 100);
    await repository.updateSyncProgress("a", 10); await repository.updateAdvertiserId("a", "adv", "site", true); await repository.updateReputation("a", { reputationLevelId: "green" } as never);
    await repository.markActionRequired({ marketplaceAccountId: "a", reason: MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED, actionRequiredAt: now, previousSyncStatus: "completed" });
    await repository.clearActionRequired({ marketplaceAccountId: "a", reason: MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED, restoredSyncStatus: "completed" });
    await repository.findAllActiveAccounts();
    await repository.findSyncEligibleAccounts(); await repository.findSyncEligibleAccounts(Marketplace.SHOPEE);
    await repository.findAdsSyncEligibleAccounts(); await repository.findAdsSyncEligibleAccounts(true);
    await repository.findOnboardingRecoveryCandidates(5);
    await repository.findEligibleForVisitsBackfill(); await repository.findEligibleForVisitsBackfill(true);
    assert.equal(writes.some((call) => call[1].data?.lastSyncAt instanceof Date), true);
  });

  it("reconcilia billing globalmente ou por usuário", async () => {
    let call = 0; const wheres: any[] = [];
    const tx = { marketplaceAccount: { updateMany: async ({ where }: any) => { wheres.push(where); return { count: ++call }; } } };
    const repository = new MarketplaceAccountRepository({ $transaction: async (operation: any) => operation(tx) } as never);
    assert.deepEqual(await repository.reconcileBillingAccess({ now, userId: "u", freePlanAvailable: false }), { suspendedAccounts: 1, reactivatedAccounts: 2, reconnectRequiredAccounts: 3 });
    assert.deepEqual(await repository.reconcileBillingAccess({ now, freePlanAvailable: true }), { suspendedAccounts: 4, reactivatedAccounts: 5, reconnectRequiredAccounts: 6 });
    assert.equal(wheres[0].userId, "u"); assert.equal(wheres[3].userId, undefined);
  });
});

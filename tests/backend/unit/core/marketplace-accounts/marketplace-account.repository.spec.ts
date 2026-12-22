import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { MarketplaceAccountRepository } from "@orbmetrics/core/marketplace-accounts/marketplace-account.repository";

describe("MarketplaceAccountRepository Ads eligibility", () => {
  it("seleciona para o refresh somente contas ML confirmadas com Product Ads", async () => {
    let query: Record<string, unknown> | undefined;
    const repository = new MarketplaceAccountRepository({
      marketplaceAccount: {
        findMany: async (input: Record<string, unknown>) => {
          query = input;
          return [];
        },
      },
    } as never);

    await repository.findAdsSyncEligibleAccounts();

    assert.deepEqual(query?.where, {
      marketplace: Marketplace.MERCADO_LIVRE,
      isActive: true,
      actionRequiredReason: null,
      hasProductAds: true,
      advertiserId: { not: null },
      syncStatus: { not: "syncing" },
      OR: [
        { onboardingState: { is: null } },
        { onboardingState: { is: { status: "completed" } } },
      ],
    });
  });
});

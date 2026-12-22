import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MarketplaceAccount } from "@prisma/client";
import { MarketplaceAccountRepository } from "@orbmetrics/core/marketplace-accounts/marketplace-account.repository";
import { TokenHealthService } from "@orbmetrics/core/marketplace-accounts/token-health.service";
import type { IntegrationsService } from "@orbmetrics/core/integrations/integrations.service";
import type { NotificationService } from "@orbmetrics/core/notifications/notification.service";
import type { PrismaService } from "@orbmetrics/core/prisma/prisma.service";

const NOW = new Date("2026-07-18T21:00:00.000Z");

describe("BILLING-002 | suspensão dos marketplaces", () => {
  it("não marca o token como inválido apenas porque a conta está suspensa", async () => {
    let updates = 0;
    let integrationCalls = 0;
    const accountRepository = {
      findById: async () =>
        ({
          id: "marketplace-1",
          isActive: false,
          tokenStatus: "healthy",
        }) as MarketplaceAccount,
      update: async () => {
        updates += 1;
        throw new Error("conta suspensa não deve ser alterada");
      },
    } as unknown as MarketplaceAccountRepository;
    const integrationsService = {
      resolve: () => {
        integrationCalls += 1;
        throw new Error("conta suspensa não deve acessar o marketplace");
      },
    } as unknown as IntegrationsService;
    const notificationService = {} as NotificationService;
    const service = new TokenHealthService(
      accountRepository,
      integrationsService,
      notificationService,
    );

    const result = await service.checkHealth("marketplace-1");

    assert.equal(result, "invalid");
    assert.equal(updates, 0);
    assert.equal(integrationCalls, 0);
  });

  it("suspende, reativa e separa tokens que exigem reconexão", async () => {
    const updateInputs: Array<Record<string, unknown>> = [];
    const counts = [2, 1, 1];
    const transaction = {
      marketplaceAccount: {
        updateMany: async (input: Record<string, unknown>) => {
          updateInputs.push(input);
          return { count: counts[updateInputs.length - 1] ?? 0 };
        },
      },
    };
    const prisma = {
      $transaction: async <T>(operation: (tx: typeof transaction) => Promise<T>) =>
        operation(transaction),
    } as unknown as PrismaService;
    const repository = new MarketplaceAccountRepository(prisma);

    const result = await repository.reconcileBillingAccess({
      freePlanAvailable: false,
      now: NOW,
      userId: "user-1",
    });

    assert.deepEqual(result, {
      suspendedAccounts: 2,
      reactivatedAccounts: 1,
      reconnectRequiredAccounts: 1,
    });
    assert.deepEqual(updateInputs[0]?.data, {
      isActive: false,
      billingSuspendedAt: NOW,
      isRefreshing: false,
    });
    const entitlement = (updateInputs[0]?.where as any).NOT.user.subscription.is;
    assert.deepEqual(entitlement.OR[0].manualAccess.is, {
      revokedAt: null,
      OR: [{ endsAt: null }, { endsAt: { gt: NOW } }],
    });
    assert.equal(
      (updateInputs[1]?.where as { tokenStatus?: { not?: string } })
        .tokenStatus?.not,
      "invalid",
    );
    assert.deepEqual(updateInputs[1]?.data, {
      isActive: true,
      billingSuspendedAt: null,
    });
    assert.equal(
      (updateInputs[2]?.where as { tokenStatus?: string }).tokenStatus,
      "invalid",
    );
    assert.deepEqual(updateInputs[2]?.data, { billingSuspendedAt: null });
  });
});

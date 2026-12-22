import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { BillingRepository } from "@orbmetrics/core/billing/billing.repository";
import { ItemRepository } from "@orbmetrics/core/items/item.repository";
import { MarketplaceAccountRepository } from "@orbmetrics/core/marketplace-accounts/marketplace-account.repository";
import { OrderRepository } from "@orbmetrics/core/orders/order.repository";
import { AdsSnapshotRepository } from "@orbmetrics/core/snapshots/ads-snapshot.repository";

const transactionOptions = { maxWait: 10_000, timeout: 30_000 };

async function assertUpsertManyLimit(repository: { upsertMany(data: never[]): Promise<void> }) {
  let active = 0;
  let maxActive = 0;
  (repository as any).upsert = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise<void>((resolve) => setImmediate(resolve));
    active -= 1;
  };
  await repository.upsertMany(Array.from({ length: 8 }, () => ({} as never)));
  assert.equal(maxActive, 2);
}

describe("pressão transacional operacional", () => {
  it("limita upserts de items e orders a duas operações", async () => {
    await assertUpsertManyLimit(new ItemRepository({} as never));
    await assertUpsertManyLimit(new OrderRepository({} as never, {} as never, {} as never));
  });

  it("configura 10s/30s nas transações de item e billing", async () => {
    const itemOptions: unknown[] = [];
    const item = new ItemRepository({
      $transaction: async (operation: (tx: unknown) => unknown, options: unknown) => {
        itemOptions.push(options);
        return operation({ item: { upsert: async () => ({ id: "item-1" }) } });
      },
    } as never);
    await item.upsert({
      externalId: "external-1",
      marketplace: "SHOPEE",
      marketplaceAccountId: "account-1",
    } as never);
    assert.deepEqual(itemOptions, [transactionOptions]);

    const billingOptions: unknown[] = [];
    const billing = new BillingRepository({
      $transaction: async (operation: (tx: unknown) => unknown, options: unknown) => {
        billingOptions.push(options);
        return operation({
          userSubscription: { updateMany: async () => ({ count: 0 }) },
        });
      },
    } as never);
    await billing.expireSubscriptions({ now: new Date("2026-09-01T00:00:00Z") });
    assert.deepEqual(billingOptions, [transactionOptions]);
  });

  it("configura 10s/30s na reconciliação de billing das contas", async () => {
    const optionsSeen: unknown[] = [];
    const repository = new MarketplaceAccountRepository({
      $transaction: async (operation: (tx: unknown) => unknown, options: unknown) => {
        optionsSeen.push(options);
        let count = 0;
        return operation({
          marketplaceAccount: { updateMany: async () => ({ count: ++count }) },
        });
      },
    } as never);
    await repository.reconcileBillingAccess({ now: new Date("2026-09-01T00:00:00Z"), freePlanAvailable: false });
    assert.deepEqual(optionsSeen, [transactionOptions]);
  });

  it("repete apenas P2034 e propaga P2028 sem retry", async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError("conflict", {
      code: "P2034",
      clientVersion: "test",
    });
    let conflictAttempts = 0;
    const conflictRepository = new AdsSnapshotRepository({
      $transaction: async (operation: (tx: unknown) => unknown, options: unknown) => {
        assert.deepEqual(options, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          ...transactionOptions,
        });
        conflictAttempts += 1;
        if (conflictAttempts < 3) throw conflict;
        return operation({});
      },
    } as never);
    assert.equal(
      await (conflictRepository as any).withPromotionTransactionRetry(async () => "ok"),
      "ok",
    );
    assert.equal(conflictAttempts, 3);

    const expired = new Prisma.PrismaClientKnownRequestError("expired", {
      code: "P2028",
      clientVersion: "test",
    });
    let expiredAttempts = 0;
    const expiredRepository = new AdsSnapshotRepository({
      $transaction: async () => {
        expiredAttempts += 1;
        throw expired;
      },
    } as never);
    await assert.rejects(
      (expiredRepository as any).withPromotionTransactionRetry(async () => "never"),
      (error: unknown) => error === expired,
    );
    assert.equal(expiredAttempts, 1);
  });
});

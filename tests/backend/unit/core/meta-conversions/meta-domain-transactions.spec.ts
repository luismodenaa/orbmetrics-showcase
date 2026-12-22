import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BillingRepository } from "@orbmetrics/core/billing/billing.repository";
import { MarketplaceAccountRepository } from "@orbmetrics/core/marketplace-accounts/marketplace-account.repository";
const env = { ...process.env };
afterEach(() => { process.env = { ...env }; });

describe("Meta domain transactions", () => {
  it("conexão e pagamento gravam efeitos e conversões no mesmo client transacional", async () => {
    process.env.META_CONVERSIONS_ENABLED = "true"; process.env.META_PIXEL_ID = "1142458787308695"; process.env.META_PIXEL_ENABLED = "true";
    const writes: string[] = [];
    const account = { id: "a1", userId: "u1", marketplace: "SHOPEE" };
    const tx = {
      // A primeira conexão do owner é avaliada na mesma transação da criação da conta (nunca na reconexão), sob o lock do owner.
      $queryRaw: async () => { writes.push("first-connection"); return []; },
      billingConfiguration: { findUnique: async () => null },
      marketplaceAccount: { create: async () => { writes.push("account-create"); return account; }, update: async () => { writes.push("account-update"); return account; } },
      userSubscription: { findUnique: async () => null, update: async () => { writes.push("subscription"); return { userId: "u1" }; } },
      user: { findUniqueOrThrow: async () => ({ id: "u1", email: "seller@example.com", phoneNumber: null }) },
      metaAttribution: { findUnique: async () => ({ fbp: null, fbc: null, consentPreferenceId: "c1", consent: { marketing: true, userId: null, expiresAt: new Date(Date.now() + 60_000), policyVersion: process.env.COOKIE_CONSENT_POLICY_VERSION || "2026-05-11", bannerVersion: process.env.COOKIE_CONSENT_BANNER_VERSION || "1" } }) },
      metaConversionIdentity: { createManyAndReturn: async ({ data }: { data: { id: string }[] }) => data.map(item => ({ id: item.id })) },
      metaConversionEvent: { createMany: async ({ data }: { data: { id: string }[] }) => { writes.push(data[0].id); } },
    };
    const transactionOptions: unknown[] = [];
    const prisma = { $transaction: async (task: (client: typeof tx) => Promise<unknown>, options?: unknown) => { transactionOptions.push(options); return task(tx); } };
    const accounts = new MarketplaceAccountRepository(prisma as never);
    await accounts.create(account as never, true); await accounts.update("a1", {}, true);
    const billing = new BillingRepository(prisma as never);
    await billing.applyWebhookMutation("s1", { status: "ACTIVE" }, { orderId: "payment1", paidAt: new Date(), amount: 97.9, plan: "PRO" });
    assert.deepEqual(writes, ["account-create", "first-connection", "conn_u1_shopee", "account-update", "conn_u1_shopee", "subscription", "purchase_cakto_payment1"]);
    assert.deepEqual(transactionOptions, [undefined, undefined, undefined]);
  });
});

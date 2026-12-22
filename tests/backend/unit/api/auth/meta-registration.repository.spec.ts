import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthProvider, BillingPlan, BillingInterval } from "@prisma/client";
import { UsersRepository } from "@orbmetrics/api/users/users.repository";
import { AuthRepository } from "@orbmetrics/api/auth/auth.repository";

const trial = { plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY, trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 60_000) };

describe("Meta registration transaction boundary", () => {
  it("email e social persistem assinatura/identidade na mesma transação e não vazam contexto ao Prisma", async () => {
    const writes: { model: string; data: Record<string, unknown> }[] = [];
    const user = { id: "u1", email: "seller@example.com", phoneNumber: null };
    const tx = {
      user: {
        create: async ({ data }: { data: Record<string, unknown> }) => { writes.push({ model: "user", data }); return user; },
        update: async ({ data }: { data: Record<string, unknown> }) => { writes.push({ model: "user-update", data }); return user; },
      },
      userSubscription: { upsert: async ({ create }: { create: Record<string, unknown> }) => { writes.push({ model: "subscription", data: create }); } },
      authIdentity: { create: async ({ data }: { data: Record<string, unknown> }) => { writes.push({ model: "identity", data }); } },
    };
    let transactions = 0;
    const options: unknown[] = [];
    const prisma = { $transaction: async (task: (transaction: typeof tx) => Promise<unknown>, transactionOptions?: unknown) => { transactions++; options.push(transactionOptions); return task(tx); } };
    const users = new UsersRepository(prisma as never);
    const auth = new AuthRepository(prisma as never);
    await users.createWithTrial({ name: "Seller", email: user.email }, trial);
    await users.overwriteUnverifiedWithTrial("u1", { name: "Seller" }, trial);
    const identity = { provider: AuthProvider.GOOGLE, providerSubject: "provider-subject", providerEmail: user.email, emailVerified: true, isPrivateEmail: false };
    await auth.createUserWithTrialAndIdentity({ name: "Seller", email: user.email }, trial, identity);
    await auth.createUserWithTrialAndIdentity({ name: "Seller", email: user.email, phoneNumber: "11999990000" }, trial, { ...identity, emailVerified: false });
    await auth.completeUnverifiedUserWithTrialAndIdentity("u1", { name: "Seller" }, trial, identity);
    await auth.completeUnverifiedUserWithTrialAndIdentity("u1", { name: "Seller", phoneNumber: "11999990000" }, { ...trial, affiliateCodeId: "affiliate" }, { ...identity, emailVerified: false });
    assert.equal(transactions, 6);
    for (const option of options) assert.equal(option, undefined, "cadastro usa o limite padrão da transação");
    assert.equal(writes.filter(write => write.model === "identity").length, 2);
    for (const write of writes) assert.equal("metaAttribution" in write.data, false);
    const emailCreate = writes[0].data;
    assert.deepEqual(emailCreate.subscription, { create: trial });
    assert.deepEqual(emailCreate.preferences, { create: {} });
  });
  it("falha na transação de cadastro propaga e não reporta sucesso", async () => {
    const repository = new UsersRepository({ $transaction: async () => { throw new Error("database failure"); } } as never);
    await assert.rejects(repository.createWithTrial({ name: "Seller", email: "test@example.com" }, trial), /database failure/);
  });
});

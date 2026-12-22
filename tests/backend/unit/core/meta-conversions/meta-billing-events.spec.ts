import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BillingService } from "@orbmetrics/core/billing/billing.service";
import type { MetaPurchase } from "@orbmetrics/core/meta-conversions/meta-conversions.types";

const env = { ...process.env };
afterEach(() => { process.env = { ...env }; });

describe("Cakto authoritative billing and Meta intents", () => {
  it("Pix/cartão, renovação, desconto/anual e valor ausente preservam identidade e paidAt", async () => {
    process.env.META_CONVERSIONS_ENABLED = "true"; process.env.META_PIXEL_ENABLED = "true";
    process.env.META_PIXEL_ID = "1142458787308695"; process.env.CAKTO_OFFER_SCALE_ANNUAL_ID = "scale-annual";
    const paidAt = new Date();
    const purchases: (MetaPurchase | undefined)[] = [];
    let finished = 0;
    const current = { id: "s1", userId: "u1", plan: "PRO", billingInterval: "MONTHLY", accessEndsAt: null, caktoLastOrderId: null, canceledAt: null, lastPaymentAt: null, trialEndsAt: new Date(), status: "TRIALING" };
    const cases = [
      { event: "purchase_approved", data: { id: "order1", amount: "82.90", paymentMethod: "pix" } },
      { event: "subscription_renewed", data: { id: "order1", amount: "82.90", paymentMethod: "pix" } },
      { event: "purchase_approved", data: { id: "annual", amount: 1979, paymentMethod: "credit_card", offer: { id: "scale-annual" } } },
      { event: "subscription_renewed", data: { id: "missing", total_amount: "invalid" } },
    ];
    let events = cases.map((input, index) => ({ id: `webhook-${index}`, eventType: input.event, externalEventKey: `${input.event}:${input.data.id}`, processingAttemptCount: 1, payload: { data: { ...input.data, paidAt: paidAt.toISOString(), sck: "checkout" } } }));
    const service = new BillingService({
      claimPendingWebhookEvents: async () => events,
      findWebhookSubscriptionCandidates: async () => ({ byCheckoutReference: current, byCaktoSubscriptionId: null, byCustomerEmail: [] }),
      applyWebhookMutation: async (_id: string, _mutation: unknown, purchase?: MetaPurchase) => { purchases.push(purchase); },
      finishWebhookEvent: async () => { finished++; },
      getBillingConfiguration: async () => null,
    } as never, {} as never, { runExclusive: async (_id: string, task: () => Promise<void>) => task() } as never, {} as never, { getUsage: async () => ({ used: 0, ready: false }) } as never);
    const result = await service.processPendingCaktoWebhooks();
    assert.equal(result.processed, 4); assert.equal(finished, 4);
    assert.deepEqual(purchases[0], { orderId: "order1", paidAt, amount: 82.9, plan: "PRO" });
    assert.deepEqual(purchases[1], purchases[0]);
    assert.deepEqual(purchases[2], { orderId: "annual", paidAt, amount: 1979, plan: "SCALE" });
    assert.equal(purchases[3]?.amount, null);
    events = [events[0]]; process.env.META_CONVERSIONS_ENABLED = "false";
    await service.processPendingCaktoWebhooks(); assert.equal(purchases[4], undefined);
  });
});

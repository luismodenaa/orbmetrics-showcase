import * as assert from "node:assert/strict";
import { test } from "node:test";
import { SaleNotificationService } from "@orbmetrics/core/sales-notifications/sale-notification.service";

const input = {
  userId: "user-1",
  marketplaceAccountId: "account-1",
  externalOrderId: "order-1",
};

test("disabled sale push does not load order metrics or subscriptions", async () => {
  const previous = process.env.WEB_PUSH_ENABLED;
  process.env.WEB_PUSH_ENABLED = "true";
  let orderCalls = 0;
  let subscriptionCalls = 0;
  const service = new SaleNotificationService(
    { findById: async () => ({ isActive: true, userId: "user-1" }) } as never,
    { getSaleProfitability: async () => { orderCalls += 1; return null; } } as never,
    { findNotificationPreferencesByUserId: async () => ({ salePushNotificationsEnabled: false }) } as never,
    { hasActiveSubscription: async () => { subscriptionCalls += 1; return true; } } as never,
    {} as never,
  );

  try {
    assert.equal(await service.notifyConfirmedSale(input), false);
    assert.equal(orderCalls, 0);
    assert.equal(subscriptionCalls, 0);
  } finally {
    if (previous === undefined) delete process.env.WEB_PUSH_ENABLED;
    else process.env.WEB_PUSH_ENABLED = previous;
  }
});

test("eligible sale creates one push-only notification with stable dedupe", async () => {
  const previous = process.env.WEB_PUSH_ENABLED;
  process.env.WEB_PUSH_ENABLED = "true";
  const calls: unknown[][] = [];
  const service = new SaleNotificationService(
    { findById: async () => ({ isActive: true, userId: "user-1" }) } as never,
    {
      getSaleProfitability: async () => ({
        totalAmount: 100,
        marketplaceFees: 10,
        itemCost: 40,
        taxAmount: 5,
        shippingCost: 5,
        contributionAmount: 40,
        contributionMarginPercent: 40,
        hasAllCostData: true,
      }),
    } as never,
    {
      findNotificationPreferencesByUserId: async () => ({
        salePushNotificationsEnabled: true,
        notificationTone: "CASUAL",
        saleNotificationValue: "CONTRIBUTION_MARGIN",
      }),
    } as never,
    { hasActiveSubscription: async () => true } as never,
    {
      existsByDedupe: async () => false,
      createPushOnlyOnce: async (...args: unknown[]) => { calls.push(args); return true; },
    } as never,
  );

  try {
    assert.equal(await service.notifyConfirmedSale(input), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.[1], "SALE_CONFIRMED");
    assert.match(String(calls[0]?.[3]), /Margem de contribuição: R\$\s40,00/);
    assert.doesNotMatch(String(calls[0]?.[3]), /Valor:|R\$\s100,00/);
    assert.equal(calls[0]?.[4], "sale-confirmed:account-1:order-1");
    assert.deepEqual(calls[0]?.[5], { actionUrl: "/dashboard/vendas" });
  } finally {
    if (previous === undefined) delete process.env.WEB_PUSH_ENABLED;
    else process.env.WEB_PUSH_ENABLED = previous;
  }
});

test("missing user preferences default to gross sale amount", async () => {
  const previous = process.env.WEB_PUSH_ENABLED;
  process.env.WEB_PUSH_ENABLED = "true";
  const calls: unknown[][] = [];
  const service = new SaleNotificationService(
    { findById: async () => ({ isActive: true, userId: "user-1" }) } as never,
    { getSaleProfitability: async () => ({
      totalAmount: 100,
      contributionAmount: -10,
      contributionMarginPercent: -10,
      hasAllCostData: true,
    }) } as never,
    { findNotificationPreferencesByUserId: async () => null } as never,
    { hasActiveSubscription: async () => true } as never,
    {
      existsByDedupe: async () => false,
      createPushOnlyOnce: async (...args: unknown[]) => { calls.push(args); return true; },
    } as never,
  );
  try {
    assert.equal(await service.notifyConfirmedSale(input), true);
    assert.equal(calls[0]?.[2], "Venda aprovada!");
    assert.match(String(calls[0]?.[3]), /^Valor: R\$\s100,00$/);
    assert.doesNotMatch(String(calls[0]?.[3]), /margem|-10/i);
  } finally {
    if (previous === undefined) delete process.env.WEB_PUSH_ENABLED;
    else process.env.WEB_PUSH_ENABLED = previous;
  }
});

import * as assert from "node:assert/strict";
import { test } from "node:test";
import { buildSaleNotificationCopy } from "@orbmetrics/core/sales-notifications/sale-notification-copy";

const profitability = {
  orderId: "order-1",
  externalId: "external-1",
  marketplaceAccountId: "account-1",
  totalAmount: 249.9,
  marketplaceFees: 30,
  productCost: 100,
  accountTax: 20,
  shippingCost: 10,
  contributionAmount: 89.9,
  contributionMarginPercent: 35.974,
  hasAllCostData: true,
};

test("gross amount mode shows only the sale value in both tones", () => {
  const copy = buildSaleNotificationCopy(profitability, "CASUAL", "GROSS_AMOUNT");

  assert.equal(copy.title, "Aí sim! Pingou mais uma venda 😎💸");
  assert.match(copy.body, /^Valor: R\$\s249,90$/);
  assert.doesNotMatch(copy.title + copy.body, /margem|89,90|36,0/i);
  const serious = buildSaleNotificationCopy(profitability, "SERIOUS", "GROSS_AMOUNT");
  assert.equal(serious.title, "Venda aprovada!");
  assert.equal(serious.body, copy.body);
});

test("contribution mode shows only calculated margin in both tones", () => {
  const copy = buildSaleNotificationCopy(profitability, "CASUAL", "CONTRIBUTION_MARGIN");
  assert.equal(copy.title, "Aí sim! Pingou mais uma venda 😎💸");
  assert.match(copy.body, /^Margem de contribuição: R\$\s89,90 \(36,0%\)$/);
  assert.doesNotMatch(copy.title + copy.body, /249,90|após Ads/i);
  const serious = buildSaleNotificationCopy(profitability, "SERIOUS", "CONTRIBUTION_MARGIN");
  assert.equal(serious.title, "Venda aprovada!");
  assert.equal(serious.body, copy.body);
});

test("casual sale copy does not celebrate a confirmed loss", () => {
  const copy = buildSaleNotificationCopy(
    {
      ...profitability,
      contributionAmount: -10,
      contributionMarginPercent: -4,
    },
    "CASUAL",
    "CONTRIBUTION_MARGIN",
  );

  assert.equal(copy.title, "Ih... essa venda saiu no prejuízo 😬");
  assert.match(copy.body, /Margem de contribuição: -R\$\s10,00/);
});

test("casual sale copy stays neutral when profitability is estimated", () => {
  const copy = buildSaleNotificationCopy(
    {
      ...profitability,
      contributionAmount: -10,
      contributionMarginPercent: -4,
      hasAllCostData: false,
    },
    "CASUAL",
    "CONTRIBUTION_MARGIN",
  );

  assert.equal(copy.title, "Aí sim! Pingou mais uma venda 😎💸");
  assert.match(copy.body, /Margem de contribuição estimada/);
});

test("serious sale copy identifies an estimated contribution when costs are missing", () => {
  const copy = buildSaleNotificationCopy(
    { ...profitability, hasAllCostData: false },
    "SERIOUS",
    "CONTRIBUTION_MARGIN",
  );

  assert.equal(copy.title, "Venda aprovada!");
  assert.match(copy.body, /Margem de contribuição estimada/);
});

test("gross mode does not disclose a loss in the casual title", () => {
  const copy = buildSaleNotificationCopy(
    { ...profitability, contributionAmount: -10, contributionMarginPercent: -4 },
    "CASUAL",
    "GROSS_AMOUNT",
  );
  assert.equal(copy.title, "Aí sim! Pingou mais uma venda 😎💸");
  assert.doesNotMatch(copy.body, /-10|margem/i);
});

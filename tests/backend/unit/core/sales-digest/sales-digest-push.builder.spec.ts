import * as assert from "node:assert/strict";
import { test } from "node:test";
import { SalesDigestSlot } from "@prisma/client";
import { buildSalesDigestPushCopy } from "@orbmetrics/core/sales-digest/sales-digest-push.builder";
import type { SalesDigestReportPayload } from "@orbmetrics/core/sales-digest/sales-digest.types";

function report(
  slot: SalesDigestSlot,
  overrides: Partial<SalesDigestReportPayload["consolidated"]> = {},
): SalesDigestReportPayload {
  return {
    slot,
    reportDayKey: "2026-07-31",
    reportDayLabel: "31/07/2026",
    name: "Maria",
    tone: "CASUAL",
    consolidated: {
      revenue: 1_250,
      orders: 5,
      units: 7,
      cancelled: 0,
      visits: 100,
      adSpend: 50,
      grossProfit: 250,
      contributionProfit: 300,
      contributionMargin: 24,
      avgTicket: 250,
      ...overrides,
    },
    comparison: {
      comparisonDayLabel: "30/07/2026",
      revenuePct: "+12.0%",
      ordersPct: "+10.0%",
    },
    accounts: [],
    hourlyBuckets: [],
  };
}

test("digest push stays short and exposes revenue plus contribution margin", () => {
  const strongMorning = report(SalesDigestSlot.MORNING);
  strongMorning.comparison = {
    comparisonDayLabel: "30/07/2026",
    revenuePct: "+25.0%",
    ordersPct: "+20.0%",
  };
  const copy = buildSalesDigestPushCopy(strongMorning, "CASUAL");

  assert.equal(copy.title, "Olha só... ontem vendeu pra caramba, hein 🚀💰");
  assert.match(copy.body, /Faturamento R\$\s1\.250,00/);
  assert.match(copy.body, /Margem de Contribuição R\$\s300,00 \(24,0%\)/);
  assert.match(copy.body, /Toque pra ver como ficou/);
  assert.ok(copy.body.length <= 180);
});

test("casual morning digest calls out a loss before sales growth", () => {
  const lossMorning = report(SalesDigestSlot.MORNING, {
    contributionProfit: -75,
    contributionMargin: -6,
  });

  const copy = buildSalesDigestPushCopy(lossMorning, "CASUAL");

  assert.equal(copy.title, "Eita... ontem fechou no prejuízo 😬");
});

test("casual morning digest distinguishes sales without profit", () => {
  const noProfitMorning = report(SalesDigestSlot.MORNING, {
    contributionProfit: 0,
    contributionMargin: 0,
  });

  const copy = buildSalesDigestPushCopy(noProfitMorning, "CASUAL");

  assert.equal(copy.title, "Vish... ontem vendeu, mas não sobrou lucro 👀");
});

test("casual evening digest comments on the partial loss", () => {
  const lossEvening = report(SalesDigestSlot.EVENING, {
    contributionProfit: -25,
    contributionMargin: -2,
  });

  const copy = buildSalesDigestPushCopy(lossEvening, "CASUAL");

  assert.equal(
    copy.title,
    "Vish... até agora o dia tá no prejuízo, hein 😬",
  );
});

test("casual evening digest identifies a day without sales", () => {
  const emptyEvening = report(SalesDigestSlot.EVENING, {
    revenue: 0,
    orders: 0,
    units: 0,
    contributionProfit: 0,
    contributionMargin: 0,
  });

  const copy = buildSalesDigestPushCopy(emptyEvening, "CASUAL");

  assert.equal(copy.title, "Opa... ainda não saiu venda hoje 👀");
});

test("serious evening digest has factual title", () => {
  const copy = buildSalesDigestPushCopy(report(SalesDigestSlot.EVENING), "SERIOUS");
  assert.equal(copy.title, "Resumo de vendas do dia");
});

test("serious morning digest classifies positive, negative and stable comparisons", () => {
  assert.equal(
    buildSalesDigestPushCopy(
      report(SalesDigestSlot.MORNING, { contributionProfit: 1 }),
      "SERIOUS",
    ).title,
    "Vendas de ontem ficaram acima do dia anterior",
  );

  const lower = report(SalesDigestSlot.MORNING, { contributionProfit: 1 });
  lower.comparison = { comparisonDayLabel: "30/07/2026", revenuePct: "-5.0%", ordersPct: "-5.0%" };
  assert.equal(buildSalesDigestPushCopy(lower, "SERIOUS").title, "Vendas de ontem ficaram abaixo do dia anterior");

  const stable = report(SalesDigestSlot.MORNING, { contributionProfit: 1 });
  stable.comparison = { comparisonDayLabel: "30/07/2026", revenuePct: "0.0%", ordersPct: "0.0%" };
  assert.equal(buildSalesDigestPushCopy(stable, "SERIOUS").title, "Resumo das vendas de ontem");
});

test("casual digest covers empty and positive/negative comparison states", () => {
  assert.equal(
    buildSalesDigestPushCopy(
      report(SalesDigestSlot.MORNING, { revenue: 0, orders: 0 }),
      "CASUAL",
    ).title,
    "Ontem não saiu venda por aqui 👀",
  );

  const lower = report(SalesDigestSlot.MORNING, { contributionProfit: 1 });
  lower.comparison = { comparisonDayLabel: "30/07/2026", revenuePct: "-5.0%", ordersPct: "-5.0%" };
  assert.equal(buildSalesDigestPushCopy(lower, "CASUAL").title, "Ontem deu lucro, mas as vendas deram uma caída 👀");

  const stable = report(SalesDigestSlot.MORNING, { contributionProfit: 1 });
  stable.comparison = { comparisonDayLabel: "30/07/2026", revenuePct: "0.0%", ordersPct: "0.0%" };
  assert.equal(buildSalesDigestPushCopy(stable, "CASUAL").title, "Boa! Ontem fechou no lucro 😎💰");

  assert.equal(
    buildSalesDigestPushCopy(report(SalesDigestSlot.EVENING, { contributionProfit: 10 }), "CASUAL").title,
    "Boa! Até agora o dia tá dando lucro 😎💰",
  );
  assert.equal(
    buildSalesDigestPushCopy(report(SalesDigestSlot.EVENING, { contributionProfit: 0, orders: 1 }), "CASUAL").title,
    "Eita... vendeu, mas o lucro não apareceu 👀",
  );
});

test("digest without comparison keeps the neutral title", () => {
  const withoutComparison = report(SalesDigestSlot.MORNING, {
    contributionProfit: 1,
  });
  withoutComparison.comparison = null;

  assert.equal(
    buildSalesDigestPushCopy(withoutComparison, "CASUAL").title,
    "Boa! Ontem fechou no lucro 😎💰",
  );
});

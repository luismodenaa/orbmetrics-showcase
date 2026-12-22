import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  buildEveningDigestEmail,
  buildHourBarChartHtml,
  buildMorningDigestEmail,
  formatBRL,
  formatCompactNumber,
  marketplaceLabel,
  pctDelta,
} from "@orbmetrics/core/sales-digest/sales-digest-email.builder";

const agg = {
  revenue: 1500.5,
  orders: 3,
  units: 5,
  cancelled: 1,
  visits: 100,
  adSpend: 50,
  grossProfit: 700,
  contributionProfit: 500,
  contributionMargin: 33.3,
  avgTicket: 500.17,
};

describe("sales digest email builder", () => {
  const originalFrontendUrl = process.env.FRONTEND_URL;
  afterEach(() => {
    if (originalFrontendUrl === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = originalFrontendUrl;
  });

  it("formata valores, marketplaces e variações", () => {
    assert.match(formatBRL(12.5), /12,50/);
    assert.equal(formatCompactNumber(1234), "1.234");
    assert.equal(marketplaceLabel("MERCADO_LIVRE"), "Mercado Livre");
    assert.equal(marketplaceLabel("SHOPEE"), "Shopee");
    assert.equal(marketplaceLabel("AMAZON"), "Amazon");
    assert.equal(marketplaceLabel("MAGALU"), "Magalu");
    assert.equal(marketplaceLabel("OUTRO" as never), "OUTRO");
    assert.equal(pctDelta(10, 0), null);
    assert.equal(pctDelta(11, 10), "+10.0%");
    assert.equal(pctDelta(9, 10), "-10.0%");
    assert.equal(pctDelta(10, 10), "0.0%");
  });

  it("gera gráfico vazio, barras positivas e rótulos canônicos", () => {
    assert.match(buildHourBarChartHtml([]), /0 pedido\(s\)/);
    const html = buildHourBarChartHtml([
      { hour: 0, orderCount: 0, revenue: 0 },
      { hour: 6, orderCount: 1, revenue: 10 },
      { hour: 12, orderCount: 4, revenue: 40 },
      { hour: 18, orderCount: 2, revenue: 20 },
      { hour: 23, orderCount: 1, revenue: 10 },
    ]);
    assert.match(html, /8 pedido\(s\)/);
    for (const label of ["00h", "06h", "12h", "18h", "23h"]) assert.match(html, new RegExp(label));
    assert.match(html, /#e5e7eb/);
    assert.match(html, /#6366f1/);
  });

  it("gera manhã completa, escapa HTML e cobre deltas e contas", () => {
    process.env.FRONTEND_URL = "https://app.example.test///";
    const result = buildMorningDigestEmail({
      name: '<Admin & "Sócio">',
      reportDayLabel: "20/08/2026",
      consolidated: agg,
      prevDayDelta: {
        comparisonDayLabel: "19/08/2026",
        revenuePct: "+10.0%",
        ordersPct: "-5.0%",
      },
      accounts: [
        { marketplaceAccountId: "a", label: "Loja <A>", marketplace: "MERCADO_LIVRE", agg },
        { marketplaceAccountId: "b", label: "Loja B", marketplace: "SHOPEE", agg: { ...agg, orders: 1 } },
      ],
      hourlyBuckets: [
        { hour: 8, orderCount: 3, revenue: 100 },
        { hour: 9, orderCount: 2, revenue: 80 },
        { hour: 10, orderCount: 1, revenue: 20 },
        { hour: 11, orderCount: 0, revenue: 0 },
      ],
    });

    assert.equal(result.subject, "📊 Resumo de vendas — 20/08/2026");
    assert.match(result.html, /&lt;Admin &amp; &quot;Sócio&quot;&gt;/);
    assert.match(result.html, /Loja &lt;A&gt;/);
    assert.match(result.html, /↑ \+10\.0%/);
    assert.match(result.html, /↓ -5\.0%/);
    assert.match(result.html, /🥇/);
    assert.match(result.html, /https:\/\/app\.example\.test\/dashboard/);
  });

  it("gera noite sem visitas e estados vazios ou neutros", () => {
    delete process.env.FRONTEND_URL;
    const result = buildEveningDigestEmail({
      name: "Ana",
      reportDayLabel: "21/08/2026",
      consolidated: agg,
      accounts: [],
      hourlyBuckets: Array.from({ length: 24 }, (_, hour) => ({ hour, orderCount: 0, revenue: 0 })),
    });
    assert.equal(result.subject, "📈 Seu dia até agora — 21/08/2026");
    assert.doesNotMatch(result.html, /Visitas/);
    assert.doesNotMatch(result.html, /Por conta conectada/);
    assert.match(result.html, /Nenhum pedido registrado/);
    assert.match(result.html, /https:\/\/orbmetrics\.example\/dashboard/);

    const neutral = buildMorningDigestEmail({
      name: "Ana",
      reportDayLabel: "dia",
      consolidated: agg,
      prevDayDelta: { comparisonDayLabel: "ontem", revenuePct: "0.0%", ordersPct: null },
      accounts: [],
      hourlyBuckets: [],
    });
    assert.match(neutral.html, /→ 0\.0%/);
    assert.match(neutral.html, /Sem base anterior/);
  });
});

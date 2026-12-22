import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TOOL_DESCRIPTIONS } from "@orbmetrics/customer-mcp/transport/tool-descriptions";

describe("tool descriptions are conditional where availability depends on the call", () => {
  it("get_sales_overview neither denies nor promises Ads-dependent values unconditionally", () => {
    const text = TOOL_DESCRIPTIONS.get_sales_overview;
    const sentences = text.split(/(?<=\.)\s+/);
    const spend = sentences.find((sentence) => sentence.startsWith("Gasto com Ads aparece"));
    const profit = sentences.find((sentence) => sentence.startsWith("Lucro após Ads e margens"));
    assert.ok(spend && profit, "spend and profit have their own sentence");
    // Spend depends on a closed period and complete daily rollups ONLY; the profit adds the cost components.
    assert.match(spend, /período termina em D-1 ou antes e todas as contas têm rollup diário de Ads em todos os dias/);
    assert.doesNotMatch(spend, /custo/i, "spend never requires the costs");
    assert.match(profit, /além disso, todos os componentes de custo são conhecidos; assim o gasto pode vir sem o lucro/);
    assert.match(profit, /netProfitAfterAds, netMarginAfterAds, grossProfit, profitMargin/);
    assert.match(text, /data\.unavailableMetrics informa o motivo/);
    // The earlier text said Ads spend and profit after Ads were unavailable regardless of the response.
    assert.doesNotMatch(text, /lucro após Ads, gasto com Ads e margens derivadas estão indisponíveis/);
    assert.doesNotMatch(text, /(Ads|lucro após Ads)[^.]*(sempre|nunca) (indispon|calcula)/i);
  });

  it("states that Ads cost-derived values are estimates and where the metadata is", () => {
    for (const tool of ["list_ad_campaigns", "get_ad_campaign_detail", "get_ad_items_performance"] as const) {
      assert.match(TOOL_DESCRIPTIONS[tool], /CMV ESTIMADO persistido na apuração \(data\.costEstimate informa método, base e intervalo/);
    }
    assert.doesNotMatch(TOOL_DESCRIPTIONS.get_ads_overview, /estimad/i);
  });

  it("the trend promises no per-day costs or profit and the ranking says it is without Ads", () => {
    assert.match(TOOL_DESCRIPTIONS.get_sales_trend, /[Cc]ustos, gasto com Ads e lucro não são fornecidos por dia/);
    assert.match(TOOL_DESCRIPTIONS.get_top_products, /sem Ads/);
  });
});

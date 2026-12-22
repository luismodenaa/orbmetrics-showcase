import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  hasUnsupportedHiddenMetrics,
  hiddenMetricsFor,
  hidesFinancialGroup,
  projectSalesSummary,
} from "@orbmetrics/core/customer-mcp/helpers/mcp-hidden-metrics";
import { callContext, memberContext } from "./fakes";

const summary = {
  totalRevenue: 100,
  totalRevenueDelta: 5,
  totalOrders: 10,
  totalOrdersDelta: 1,
  returnedRevenue: 3,
  returnedOrders: 1,
  avgTicket: 10,
  avgTicketDelta: 2,
  taxes: 4,
  taxesDelta: 1,
  fees: 5,
  feesDelta: 1,
  shippingCosts: 6,
  shippingCostsDelta: 1,
  adSpend: 7,
  adSpendDelta: 1,
  cmv: 8,
  cmvDelta: 1,
  contributionProfit: 9,
  contributionProfitDelta: 1,
  contributionMargin: 9,
  contributionMarginDelta: 1,
  netProfitAfterAds: 2,
  netProfitAfterAdsDelta: 1,
  netMarginAfterAds: 2,
  netMarginAfterAdsDelta: 1,
  grossProfit: 2,
  grossProfitDelta: 1,
  profitMargin: 2,
  profitMarginDelta: 1,
  conversionRate: 3,
  totalVisits: 50,
};

describe("hidden metrics", () => {
  it("never restricts owners", () => {
    assert.deepEqual(hiddenMetricsFor(callContext(), "dashboard.overview"), []);
  });

  it("reads the live role restrictions of members", () => {
    const context = memberContext({ "dashboard.overview": { access: "read", hiddenMetrics: ["profit"] } });
    assert.deepEqual(hiddenMetricsFor(context, "dashboard.overview"), ["profit"]);
    assert.deepEqual(hiddenMetricsFor(memberContext({}), "dashboard.overview"), []);
  });

  it("keeps the whole summary when nothing is hidden", () => {
    const projected = projectSalesSummary(summary, []);
    assert.deepEqual(projected.summary, summary);
    assert.deepEqual(projected.omitted, []);
  });

  for (const metric of ["revenue", "profit", "margin", "cost", "tax"]) {
    it(`hiding ${metric} removes the linked financial group, deltas and ratios entirely`, () => {
      const { summary: projected, omitted } = projectSalesSummary(summary, [metric]);
      for (const field of [
        "totalRevenue", "totalRevenueDelta", "returnedRevenue", "avgTicket", "avgTicketDelta", "taxes", "fees",
        "shippingCosts", "adSpend", "cmv", "contributionProfit", "contributionMargin", "netProfitAfterAds",
        "netMarginAfterAds", "grossProfit", "profitMargin", "cmvDelta", "profitMarginDelta",
      ]) {
        assert.equal(field in projected, false, `${field} must be absent`);
        assert.ok(omitted.includes(field));
      }
      assert.equal(projected.totalOrders, 10);
      assert.equal(projected.totalVisits, 50);
      assert.equal(projected.returnedOrders, 1);
      assert.ok(!Object.values(projected).includes(null), "omitted, never nulled");
      assert.equal(hidesFinancialGroup([metric]), true);
    });
  }

  it("hiding avgTicket hides the whole revenue group: revenue / orders would rebuild it (previously only the ticket fields were removed)", () => {
    const { summary: projected, omitted } = projectSalesSummary(summary, ["avgTicket"]);
    assert.ok(omitted.includes("avgTicket") && omitted.includes("avgTicketDelta") && omitted.includes("totalRevenue"));
    assert.equal("totalRevenue" in projected, false);
    assert.equal(projected.totalOrders, summary.totalOrders, "counts outside the algebra stay available");
    assert.equal(hidesFinancialGroup(["avgTicket"]), true);
  });

  it("fails closed when another screen restricts metrics with an unknown vocabulary", () => {
    const context = memberContext({
      "dashboard.overview": { access: "read", hiddenMetrics: ["revenue"] },
      "ads.campaigns": { access: "read", hiddenMetrics: ["spend"] },
    });
    assert.equal(hasUnsupportedHiddenMetrics(context, ["dashboard.overview"]), false);
    assert.equal(hasUnsupportedHiddenMetrics(context, ["ads.campaigns"]), true);
    assert.equal(hasUnsupportedHiddenMetrics(callContext(), ["ads.campaigns"]), false);
  });
});

import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { buildAdsResponseMeta } from "@orbmetrics/core/ads-analytics/queries/ads-response-meta.helpers";

describe("metadados de cobertura de Ads", () => {
  it("usa o menor dataThrough entre contas, não a conta mais adiantada", () => {
    const meta = buildAdsResponseMeta(
      [
        {
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.MERCADO_LIVRE,
          date: new Date("2026-08-24T00:00:00.000Z"),
        },
        {
          marketplaceAccountId: "account-2",
          marketplace: Marketplace.MERCADO_LIVRE,
          date: new Date("2026-08-23T00:00:00.000Z"),
        },
      ],
      ["account-1", "account-2"],
    );

    assert.equal(meta.dataThrough, "2026-08-23");
    assert.equal(meta.coverage.successfulAccounts, 2);
  });

  it("traduz availability provider da Shopee sem confundir ausência com zero", () => {
    const meta = buildAdsResponseMeta(
      [
        {
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.SHOPEE,
          date: new Date("2026-08-24T00:00:00.000Z"),
          attributionModel: "DIRECT_BROAD_INCLUSIVE",
          metricAvailability: {
            spend: true,
            impressions: true,
            clicks: true,
            ctr: false,
            directGmv: true,
            broadGmv: true,
            directOrders: false,
            broadOrders: true,
            directItemsSold: false,
            broadItemsSold: true,
          },
        },
      ],
      ["account-1"],
    );

    assert.equal(meta.metricAvailability.adSpend, "available");
    assert.equal(meta.metricAvailability.ctr, "unavailable");
    assert.equal(meta.metricAvailability.cpc, "derived");
    assert.equal(meta.metricAvailability.totalAttributedRevenue, "available");
    assert.equal(meta.metricAvailability.indirectAmount, "unavailable");
    assert.deepEqual(meta.attributionModels, ["DIRECT_BROAD_INCLUSIVE"]);
  });

  it("sinaliza vazio, cobertura parcial e modelos mistos sem fabricar suporte", () => {
    const empty = buildAdsResponseMeta([], ["account-1"]);
    assert.equal(empty.dataThrough, null);
    assert.equal(empty.freshness, "unavailable");
    assert.deepEqual(empty.coverage, {
      expectedAccounts: 1,
      successfulAccounts: 0,
      failedAccounts: 1,
      unsupportedAccounts: 0,
    });

    const partial = buildAdsResponseMeta(
      [
        {
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.MERCADO_LIVRE,
          date: new Date("2026-08-23T00:00:00.000Z"),
          metricAvailability: {
            adSpend: "derived",
            broadGmv: "available",
            ignored: "invalid",
          },
        },
        {
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.SHOPEE,
          date: new Date("2026-08-24T00:00:00.000Z"),
          attributionModel: "SHOPEE_BROAD",
          metricAvailability: {},
        },
      ],
      ["account-1", "account-2"],
    );
    assert.equal(partial.dataThrough, "2026-08-24");
    assert.equal(partial.freshness, "partial");
    assert.equal(partial.metricAvailability.adSpend, "partial");
    assert.deepEqual(new Set(partial.attributionModels), new Set([
      "DIRECT_INDIRECT_ADDITIVE",
      "DIRECT_BROAD_INCLUSIVE",
    ]));
  });

  it("deriva somente métricas comprovadas pelos booleanos provider", () => {
    const meta = buildAdsResponseMeta(
      [
        {
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.SHOPEE,
          date: new Date("2026-08-24T00:00:00.000Z"),
          metricAvailability: {
            spend: false,
            impressions: false,
            clicks: false,
            directGmv: false,
            broadGmv: false,
            directOrders: false,
            broadOrders: false,
            directItemsSold: false,
            broadItemsSold: false,
          },
        },
      ],
      undefined,
    );
    assert.equal(meta.coverage.expectedAccounts, 1);
    assert.equal(meta.metricAvailability.adSpend, "unavailable");
    assert.equal(meta.metricAvailability.ctr, "unavailable");
    assert.equal(meta.metricAvailability.cpc, "unavailable");
    assert.equal(meta.metricAvailability.totalAttributedRevenue, "unavailable");
    assert.equal(meta.metricAvailability.attributedOrders, "unavailable");
    assert.equal(meta.metricAvailability.attributedItemsSold, "unavailable");
  });
});

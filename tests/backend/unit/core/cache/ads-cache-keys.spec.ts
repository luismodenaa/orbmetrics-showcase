import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  adsLiveCostCurrentKey,
  adsLiveCostHistoryKey,
} from "@orbmetrics/core/sync/ads-live-cost-cache-keys";

describe("CACHE-001 | chaves de custo intradiário de Ads", () => {
  it("isola estado atual e histórico por marketplaceAccountId", () => {
    assert.equal(
      adsLiveCostCurrentKey("account-a"),
      "ads-live-cost:current:account-a",
    );
    assert.equal(
      adsLiveCostHistoryKey("account-a"),
      "ads-live-cost:history:account-a",
    );
    assert.notEqual(
      adsLiveCostCurrentKey("account-a"),
      adsLiveCostCurrentKey("account-b"),
    );
  });
});

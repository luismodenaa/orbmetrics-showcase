import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ShopeeOrderEventualConsistencyError } from "@orbmetrics/core/integrations/shopee/errors/shopee-order-eventual-consistency.error";
import { createShopeeMissingOrderError } from "@orbmetrics/core/integrations/shopee/shopee-order-availability";

describe("createShopeeMissingOrderError", () => {
  it("AC-SHOPEE-01 usa erro transitório tipado somente no webhook", () => {
    assert.ok(
      createShopeeMissingOrderError("ORDER-1", "webhook") instanceof
        ShopeeOrderEventualConsistencyError,
    );
  });

  it("AC-SHOPEE-02 preserva NotFound nas leituras não-webhook", () => {
    for (const source of ["manual", "scheduler"] as const) {
      const error = createShopeeMissingOrderError("ORDER-1", source);
      const httpError = error as Error & { getStatus: () => number };
      assert.equal(error.name, "NotFoundException");
      assert.equal(httpError.getStatus(), 404);
    }
  });
});

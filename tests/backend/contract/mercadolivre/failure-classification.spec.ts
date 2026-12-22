import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyMlFailure,
  isMlSellerLightningOfferUnavailable,
} from "@orbmetrics/core/integrations/mercadolivre/ml-failure-classifier";

describe("INT-001 | classificação de falhas Mercado Livre", () => {
  const transientCases = [
    { statusCode: 429, errorMessage: "Too many requests" },
    { statusCode: 503, errorMessage: "Service unavailable" },
    {
      statusCode: 400,
      errorMessage:
        "The request could not be completed due to internal capacity constraints. Please try again shortly.",
    },
    { statusCode: null, errorMessage: "Timeout aguardando refresh do token" },
  ];

  for (const signals of transientCases) {
    it(`mantém falha transitória recuperável: ${signals.errorMessage}`, () => {
      const result = classifyMlFailure(signals);

      assert.equal(result.category, "transient");
      assert.equal(result.classification, "transient_provider");
      assert.equal(result.retryable, true);
    });
  }

  it("não considera erro de autenticação recuperável", () => {
    const result = classifyMlFailure({
      statusCode: 401,
      errorMessage: "invalid token",
    });

    assert.equal(result.category, "auth");
    assert.equal(result.classification, "auth_terminal");
    assert.equal(result.retryable, false);
  });

  it("normaliza a regra de desconto mínimo sem perder a classificação", () => {
    const result = classifyMlFailure({
      statusCode: 400,
      errorMessage: JSON.stringify({
        message: "validation error",
        cause: [{ code: "MINIMUM_DISCOUNT_PERCENT" }],
      }),
    });

    assert.equal(result.category, "validation");
    assert.match(result.errorMessage, /desconto maior que 5%/i);
  });

  it("reconhece somente o 404 específico de Lightning indisponível", () => {
    assert.equal(
      isMlSellerLightningOfferUnavailable({
        response: {
          status: 404,
          data: {
            message:
              "Seller lightning offers are not available in open platform",
          },
        },
      }),
      true,
    );
    assert.equal(
      isMlSellerLightningOfferUnavailable({
        response: {
          status: 404,
          data: { message: "Promotion offer not found" },
        },
      }),
      false,
    );
    assert.equal(
      isMlSellerLightningOfferUnavailable({
        response: {
          status: 500,
          data: {
            message:
              "Seller lightning offers are not available in open platform",
          },
        },
      }),
      false,
    );
  });
});

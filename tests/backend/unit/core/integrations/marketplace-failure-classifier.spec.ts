import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import {
  classifyMarketplaceFailure,
  classifyMarketplaceFailureFromUnknown,
  extractMarketplaceFailureSignals,
} from "@orbmetrics/core/integrations/marketplace-failure-classifier";
import {
  MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS,
  MarketplaceAccountActionRequiredError,
} from "@orbmetrics/core/integrations/base/marketplace-account-action-required.error";

const axiosError = (status: number | undefined, data: unknown, message = "provider") =>
  Object.assign(new Error(message), {
    isAxiosError: true,
    response: status === undefined ? undefined : { status, data },
  });

describe("classifyMarketplaceFailure", () => {
  it("preserva as classificações do Mercado Livre", () => {
    assert.equal(
      classifyMarketplaceFailure(Marketplace.MERCADO_LIVRE, {
        statusCode: 404,
        errorMessage: "missing",
      }).category,
      "not_found",
    );
    assert.equal(
      classifyMarketplaceFailureFromUnknown(
        Marketplace.MERCADO_LIVRE,
        axiosError(503, { message: "unavailable" }),
      ).retryable,
      true,
    );
    assert.equal(extractMarketplaceFailureSignals(new Error("local")).errorMessage, "local");
  });

  it("classifica todos os grupos da Shopee por status e código", () => {
    const cases = [
      [{ statusCode: 404, errorMessage: "missing" }, "not_found", false],
      [{ statusCode: 401, errorMessage: "token" }, "auth", false],
      [{ statusCode: 429, errorMessage: "limit" }, "transient", true],
      [{ statusCode: 400, errorMessage: "invalid" }, "validation", false],
      [{ statusCode: null, errorMessage: "contract" }, "provider_contract", false],
      [{ errorMessage: "too many requests" }, "transient", true],
      [{ errorMessage: "permission denied" }, "auth", false],
      [{ responseBody: { error: "error_rate_limit" } }, "transient", true],
      [{ responseBody: { error: "source_ip_undeclared" } }, "auth", false],
    ] as const;

    for (const [signals, category, retryable] of cases) {
      const result = classifyMarketplaceFailure(Marketplace.SHOPEE, signals);
      assert.equal(result.category, category);
      assert.equal(result.retryable, retryable);
    }
  });

  it("detecta cadastro obrigatório por código, mensagem e erro de domínio", () => {
    assert.equal(
      classifyMarketplaceFailure(Marketplace.SHOPEE, {
        responseBody: { error: "error_kyc_auth" },
      }).category,
      "account_action_required",
    );
    assert.equal(
      classifyMarketplaceFailure(Marketplace.SHOPEE, {
        errorMessage: "provider returned ERROR_KYC_AUTH",
      }).accountActionReason,
      MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS.SHOPEE_SELLER_REGISTRATION_REQUIRED,
    );
    const domainError = new MarketplaceAccountActionRequiredError(
      MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS.SHOPEE_SELLER_REGISTRATION_REQUIRED,
      "error_kyc_auth",
      "cadastro obrigatório",
    );
    assert.equal(
      classifyMarketplaceFailureFromUnknown(Marketplace.SHOPEE, domainError).category,
      "account_action_required",
    );
  });

  it("extrai respostas Axios em string, objeto e sem resposta", () => {
    assert.equal(
      classifyMarketplaceFailureFromUnknown(
        Marketplace.SHOPEE,
        axiosError(403, "unauthorized"),
      ).category,
      "auth",
    );
    assert.equal(
      classifyMarketplaceFailureFromUnknown(
        Marketplace.SHOPEE,
        axiosError(502, { error: "upstream" }),
      ).category,
      "transient",
    );
    assert.equal(
      classifyMarketplaceFailureFromUnknown(
        Marketplace.SHOPEE,
        axiosError(undefined, undefined, "network error"),
      ).category,
      "transient",
    );
    assert.equal(
      classifyMarketplaceFailure(Marketplace.SHOPEE, {
        responseBody: ["invalid"],
      }).category,
      "provider_contract",
    );
  });
});

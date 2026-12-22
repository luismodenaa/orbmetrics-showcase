import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyMlFailure,
  classifyMlFailureFromUnknown,
  extractMlFailureSignals,
  isMlSellerLightningOfferUnavailable,
} from "@orbmetrics/core/integrations/mercadolivre/ml-failure-classifier";

describe("classifyMlFailure", () => {
  it("classifica timeout de coordenação do refresh como transitório", () => {
    const result = classifyMlFailure({
      statusCode: null,
      errorMessage: "Timeout aguardando refresh do token do Mercado Livre",
    });

    assert.equal(result.category, "transient");
    assert.equal(result.retryable, true);
  });

  it("classifica saturação de capacidade como transitória mesmo com HTTP 400", () => {
    const result = classifyMlFailure({
      statusCode: 400,
      errorMessage:
        "The request could not be completed due to internal capacity constraints. Please try again shortly.",
    });

    assert.equal(result.category, "transient");
    assert.equal(result.classification, "transient_provider");
    assert.equal(result.retryable, true);
  });

  it("preserva a classificação transitória ao atravessar o wrapper de rota", () => {
    const result = classifyMlFailureFromUnknown(
      Object.assign(new Error("Falha de transporte"), {
        cause: Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
      }),
    );
    assert.equal(result.category, "transient");
    assert.equal(result.retryable, true);
  });

  it("classifica todos os grupos de status e o fallback contratual", () => {
    assert.deepEqual(
      [404, 401, 422, 503, 418].map((statusCode) =>
        classifyMlFailure({ statusCode, errorMessage: "falha" }),
      ).map(({ category, classification, retryable }) => ({
        category,
        classification,
        retryable,
      })),
      [
        { category: "not_found", classification: "not_found", retryable: false },
        { category: "auth", classification: "auth_terminal", retryable: false },
        {
          category: "validation",
          classification: "validation_provider",
          retryable: false,
        },
        {
          category: "transient",
          classification: "transient_provider",
          retryable: true,
        },
        {
          category: "provider_contract",
          classification: "provider_contract",
          retryable: false,
        },
      ],
    );
  });

  it("extrai sinais de Axios, HttpException, response-like, Error e primitivos", () => {
    const axiosError = Object.assign(new Error("axios fallback"), {
      isAxiosError: true,
      response: { status: 429, data: { message: "limit" } },
    });
    assert.deepEqual(extractMlFailureSignals(axiosError), {
      statusCode: 429,
      errorMessage: '{"message":"limit"}',
      responseBody: { message: "limit" },
    });

    assert.deepEqual(
      extractMlFailureSignals({
        getStatus: () => 422,
        getResponse: () => "corpo inválido",
      }),
      {
        statusCode: 422,
        errorMessage: "corpo inválido",
        responseBody: "corpo inválido",
      },
    );
    assert.deepEqual(
      extractMlFailureSignals({ response: { status: "bad", data: null }, message: "m" }),
      { statusCode: null, errorMessage: "m", responseBody: null },
    );
    assert.deepEqual(extractMlFailureSignals(new Error("direto")), {
      statusCode: null,
      errorMessage: "direto",
    });
    assert.deepEqual(extractMlFailureSignals(7), {
      statusCode: null,
      errorMessage: "7",
    });
  });

  it("segue causas, protege ciclos, profundidade e getters hostis", () => {
    assert.deepEqual(
      extractMlFailureSignals({ cause: { response: { status: 410, data: "gone" } } }),
      { statusCode: 410, errorMessage: "gone", responseBody: "gone" },
    );

    const cyclic: { cause?: unknown } = {};
    cyclic.cause = cyclic;
    assert.equal(extractMlFailureSignals(cyclic).errorMessage, "[object Object]");

    let nested: unknown = new Error("fim");
    for (let index = 0; index < 9; index += 1) nested = { cause: nested };
    assert.equal(extractMlFailureSignals(nested).errorMessage, "Erro encadeado inválido");

    const hostile = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(hostile, "cause", {
      get() {
        throw new Error("getter hostil");
      },
    });
    assert.deepEqual(extractMlFailureSignals(hostile), {
      statusCode: null,
      errorMessage: "Erro desconhecido",
    });
  });

  it("normaliza mensagens conhecidas do marketplace sem duplicação", () => {
    const result = classifyMlFailure({
      statusCode: 400,
      errorMessage: JSON.stringify({
        message: "maximum period cannot exceed the allowed",
        causes: [
          { error_code: "FINAL_PRICE_TOO_HIGH_LOYALTY" },
          { code: "MINIMUM_DISCOUNT_PERCENT" },
          { error: "ERROR_CREDIBILITY_DISCOUNTED_PRICE" },
          { code: "MINIMUM_DISCOUNT_PERCENT" },
        ],
      }),
    });

    assert.match(result.errorMessage, /fidelidade precisa ser menor/i);
    assert.match(result.errorMessage, /desconto maior que 5%/i);
    assert.match(result.errorMessage, /desconto não é crível/i);
    assert.match(result.errorMessage, /no máximo 1 mês/i);
    assert.equal((result.errorMessage.match(/maior que 5%/gi) ?? []).length, 1);
  });

  it("usa mensagem do corpo e preserva texto inválido ou vazio", () => {
    assert.equal(
      classifyMlFailure({
        statusCode: 400,
        errorMessage: "texto cru",
        responseBody: { message: "mensagem limpa", cause: "inválida" },
      }).errorMessage,
      "mensagem limpa",
    );
    assert.equal(
      classifyMlFailure({ statusCode: null, errorMessage: "{json quebrado}" })
        .errorMessage,
      "{json quebrado}",
    );
    assert.equal(
      classifyMlFailure({ statusCode: null, errorMessage: "   " }).errorMessage,
      "Erro desconhecido",
    );
  });

  it("detecta apenas a indisponibilidade específica de lightning offer", () => {
    const message = "Seller lightning offers are not available in open platform";
    assert.equal(
      isMlSellerLightningOfferUnavailable({
        response: { status: 404, data: { message } },
      }),
      true,
    );
    assert.equal(
      isMlSellerLightningOfferUnavailable({
        response: { status: 500, data: { message } },
      }),
      false,
    );
    assert.equal(isMlSellerLightningOfferUnavailable(new Error(message)), false);
  });
});

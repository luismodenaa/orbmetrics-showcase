import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import axios from "axios";
import {
  buildPublicAppUrl,
  describeOAuthCallbackFailure,
} from "./oauth-callback.ts";

describe("buildPublicAppUrl", () => {
  it("usa a origem pública configurada em vez do endereço interno do container", () => {
    const result = buildPublicAppUrl(
      "/login?oauth_error=failed",
      "http://0.0.0.0:3000",
      "https://orbmetrics.example",
    );

    assert.equal(
      result.toString(),
      "https://orbmetrics.example/login?oauth_error=failed",
    );
  });

  it("usa a origem da request somente quando FRONTEND_URL não está configurada", () => {
    const result = buildPublicAppUrl(
      "/dashboard",
      "http://localhost:3000",
      undefined,
    );

    assert.equal(result.toString(), "http://localhost:3000/dashboard");
  });

  it("nunca usa endereço local como origem pública em produção", () => {
    const result = buildPublicAppUrl(
      "/dashboard",
      "http://0.0.0.0:3000",
      "http://localhost:3000",
      "production",
    );

    assert.equal(result.toString(), "https://orbmetrics.example/dashboard");
  });
});

describe("describeOAuthCallbackFailure", () => {
  it("expõe apenas status e código de transporte", () => {
    const error = new axios.AxiosError(
      "mensagem que não deve ir para o log estruturado",
      "ERR_BAD_RESPONSE",
      undefined,
      undefined,
      { status: 401, data: { token: "segredo" } } as never,
    );

    assert.deepEqual(describeOAuthCallbackFailure(error), {
      axiosCode: "ERR_BAD_RESPONSE",
      upstreamStatus: 401,
    });
  });
});

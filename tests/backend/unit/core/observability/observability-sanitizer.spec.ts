import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  sanitizeObservabilityText,
  toSanitizedJson,
} from "@orbmetrics/core/observability/observability-sanitizer";

describe("observability sanitizer", () => {
  it("FR-PUSH-05 remove credenciais e endpoint Web Push em qualquer nível", () => {
    const sanitized = toSanitizedJson({
      cause: {
        endpoint: "https://push.example.test/private-subscription",
        keys: { p256dh: "public-secret", auth: "auth-secret" },
        vapid_private_key: "private-secret",
      },
    });
    assert.deepEqual(sanitized, {
      cause: {
        endpoint: "[REDACTED]",
        keys: { p256dh: "[REDACTED]", auth: "[REDACTED]" },
        vapid_private_key: "[REDACTED]",
      },
    });
    assert.equal(
      sanitizeObservabilityText(
        "endpoint=https://push.example.test/a auth=secret p256dh=secret accessToken=token-value",
      ),
      "endpoint=[REDACTED] auth=[REDACTED] p256dh=[REDACTED] accessToken=[REDACTED]",
    );
  });

  it("remove credenciais, PII e segredos embutidos em textos", () => {
    const value = sanitizeObservabilityText(
      'Bearer abc.def token=abc password=p api_key=k https://user:pass@example.test ' +
        '"client_secret":"secret" user@example.com 123.456.789-10 ' +
        "12.345.678/0001-90 192.168.0.1",
    );
    assert.doesNotMatch(value, /abc\.def|token=abc|password=p|api_key=k|:pass@|user@example|123\.456|12\.345|192\.168/);
    assert.match(value, /Bearer \[REDACTED\]/);
    assert.match(value, /\[REDACTED_EMAIL\]/);
    assert.match(value, /\[REDACTED_CPF\]/);
    assert.match(value, /\[REDACTED_CNPJ\]/);
    assert.match(value, /\[REDACTED_IP\]/);
    assert.equal(sanitizeObservabilityText("abcdef", 3), "abc...[truncated]");
  });

  it("normaliza todos os tipos JSON e protege profundidade, ciclos e volume", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    let deep: unknown = "fim";
    for (let index = 0; index < 9; index += 1) deep = { child: deep };
    const error = new Error("falha token=abc");
    const normalized = toSanitizedJson({
      undefinedValue: undefined,
      nullValue: null,
      finite: 2,
      infinity: Number.POSITIVE_INFINITY,
      boolean: true,
      bigint: 10n,
      symbol: Symbol("x"),
      fn: function named() {},
      date: new Date("2026-08-01T00:00:00Z"),
      url: new URL("https://example.test/?token=secret"),
      params: new URLSearchParams("token=secret&safe=ok"),
      error,
      buffer: Buffer.from("secret"),
      array: Array.from({ length: 102 }, (_, index) => index),
      cyclic,
      deep,
      accessToken: "secret",
    }) as Record<string, unknown>;

    assert.equal(normalized.undefinedValue, null);
    assert.equal(normalized.infinity, "Infinity");
    assert.equal(normalized.bigint, "10");
    assert.equal(normalized.date, "2026-08-01T00:00:00.000Z");
    assert.match(String(normalized.url), /token=\[REDACTED\]/);
    assert.deepEqual(normalized.params, { token: "[REDACTED]", safe: "ok" });
    assert.equal((normalized.error as Record<string, unknown>).message, "falha token=[REDACTED]");
    assert.equal(normalized.buffer, "<Buffer 6 bytes>");
    const normalizedArray = normalized.array as unknown[];
    assert.equal(normalizedArray[normalizedArray.length - 1], "[2 more items]");
    assert.deepEqual(normalized.cyclic, { self: "[Circular]" });
    assert.match(JSON.stringify(normalized.deep), /\[MaxDepth\]/);
    assert.equal(normalized.accessToken, "[REDACTED]");
  });

  it("retorna undefined e envelope truncado quando necessário", () => {
    assert.equal(toSanitizedJson(undefined), undefined);
    const truncated = toSanitizedJson({ safe: "x".repeat(100) }, 20) as Record<string, unknown>;
    assert.equal(truncated.truncated, true);
    assert.equal(typeof truncated.originalLength, "number");
    assert.match(String(truncated.preview), /\[truncated\]$/);
  });
});

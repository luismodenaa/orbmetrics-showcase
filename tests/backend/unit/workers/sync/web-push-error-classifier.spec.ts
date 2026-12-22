import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyWebPushSendError } from "@orbmetrics/workers/sync/web-push-error-classifier";

describe("classifyWebPushSendError", () => {
  it("AC-PUSH-01 classifica ECONNRESET dentro de AggregateError", () => {
    const failure = classifyWebPushSendError(
      new AggregateError([{ code: "ECONNRESET" }], "push failed"),
    );
    assert.equal(failure.transient, true);
    assert.equal(failure.errorCode, "provider_network_econnreset");
  });

  it("AC-PUSH-02 dá precedência a 410 aninhado", () => {
    const failure = classifyWebPushSendError({
      code: "ECONNRESET",
      cause: { statusCode: 410 },
    });
    assert.deepEqual(failure, {
      errorCode: "provider_410",
      statusCode: 410,
      transient: false,
    });
  });

  it("AC-PUSH-03 termina em cadeia cíclica", () => {
    const cyclic: { cause?: unknown } = {};
    cyclic.cause = cyclic;
    assert.equal(
      classifyWebPushSendError(cyclic).errorCode,
      "provider_client_error",
    );
  });
});

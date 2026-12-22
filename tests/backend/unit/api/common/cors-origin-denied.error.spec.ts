import * as assert from "node:assert/strict";
import { it } from "node:test";
import {
  CORS_ORIGIN_DENIED_CODE,
  CorsOriginDeniedError,
  isCorsOriginDeniedError,
} from "@orbmetrics/api/common/cors-origin-denied.error";

it("AC-SENTRY-03 suprime somente a negação CORS tipada e exata", () => {
  assert.equal(isCorsOriginDeniedError(new CorsOriginDeniedError()), true);
  assert.equal(
    isCorsOriginDeniedError(new Error("Origin não permitida por CORS")),
    false,
  );
  assert.equal(isCorsOriginDeniedError({ code: CORS_ORIGIN_DENIED_CODE }), false);
});

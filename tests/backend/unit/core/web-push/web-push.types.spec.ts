import * as assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUTOMATIC_WEB_PUSH_TYPES,
  shouldCreateWebPushDispatch,
} from "@orbmetrics/core/web-push/web-push.types";

test("new automatic sales types are explicitly allowlisted for web push", () => {
  for (const type of [
    "SALE_CONFIRMED",
    "SALES_DIGEST_MORNING",
    "SALES_DIGEST_EVENING",
  ] as const) {
    assert.equal(AUTOMATIC_WEB_PUSH_TYPES.has(type), true);
    assert.equal(shouldCreateWebPushDispatch(type), true);
  }
});

test("an unrelated notification type does not gain web push by side effect", () => {
  assert.equal(shouldCreateWebPushDispatch("ORDER_CANCELLED"), false);
});

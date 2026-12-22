import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BillingController } from "@orbmetrics/api/billing/billing.controller";
import { WebhooksController } from "@orbmetrics/api/webhooks/webhooks.controller";

const THROTTLER_NAMES = ["short", "medium", "long"];

describe("Cakto webhook ingress", () => {
  it("não aplica nenhum dos throttles globais ao endpoint Cakto", () => {
    const handler = BillingController.prototype.receiveCaktoWebhook;

    for (const name of THROTTLER_NAMES) {
      assert.equal(Reflect.getMetadata(`THROTTLER:SKIP${name}`, handler), true);
    }
  });

  it("mantém os webhooks de marketplace fora dos throttles nomeados", () => {
    for (const name of THROTTLER_NAMES) {
      assert.equal(
        Reflect.getMetadata(`THROTTLER:SKIP${name}`, WebhooksController),
        true,
      );
    }
  });
});

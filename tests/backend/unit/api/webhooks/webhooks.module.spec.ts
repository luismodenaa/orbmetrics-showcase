import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { WebhooksModule } from "@orbmetrics/api/webhooks/webhooks.module";

describe("WebhooksModule", () => {
  it("registra as filas de ingestão e reconcile de promoções", () => {
    const imports = Reflect.getMetadata(MODULE_METADATA.IMPORTS, WebhooksModule) as Array<{
      providers?: unknown[];
    }>;
    const queueModule = imports[0];
    const providerTokens =
      queueModule?.providers?.flatMap((provider) => {
        if (
          typeof provider !== "object" ||
          provider === null ||
          !("provide" in provider)
        ) {
          return [];
        }
        return [String(provider.provide)];
      }) ?? [];

    assert.ok(providerTokens.includes("BullQueue_marketplace.webhook.ingest"));
    assert.ok(
      providerTokens.includes("BullQueue_marketplace.promotions.reconcile"),
    );
    for (const name of [
      "marketplace.webhook.mercadolivre.ingest",
      "marketplace.webhook.shopee.ingest",
      "marketplace.webhook.promotions.ingest",
    ]) {
      assert.ok(providerTokens.includes(`BullQueue_${name}`));
    }
  });
});

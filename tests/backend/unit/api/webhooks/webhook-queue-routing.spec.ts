import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { Queue } from "bullmq";
import { Marketplace } from "@prisma/client";
import { SYNC_QUEUES } from "@orbmetrics/core";
import { WebhooksService } from "@orbmetrics/api/webhooks/webhooks.service";
import { calculateShopeePushAuthorization } from "@orbmetrics/api/webhooks/shopee-push-signature";

type QueueAdd = Queue["add"];

const originalShopeeCallbackUrl = process.env.SHOPEE_PUSH_CALLBACK_URL;
const originalShopeePartnerKey = process.env.SHOPEE_PUSH_PARTNER_KEY;

afterEach(() => {
  if (originalShopeeCallbackUrl === undefined) {
    delete process.env.SHOPEE_PUSH_CALLBACK_URL;
  } else {
    process.env.SHOPEE_PUSH_CALLBACK_URL = originalShopeeCallbackUrl;
  }
  if (originalShopeePartnerKey === undefined) {
    delete process.env.SHOPEE_PUSH_PARTNER_KEY;
  } else {
    process.env.SHOPEE_PUSH_PARTNER_KEY = originalShopeePartnerKey;
  }
});

function buildService() {
  const legacy = { name: "legacy" };
  const promotionsRefresh = { name: "promotions-refresh" };
  const mercadoLivre = { name: "mercado-livre" };
  const shopee = { name: "shopee" };
  const promotions = { name: "promotions" };
  const service = new WebhooksService(
    legacy as never,
    promotionsRefresh as never,
    {} as never,
    {} as never,
    {} as never,
    mercadoLivre as never,
    shopee as never,
    promotions as never,
  );
  const resolve = (
    marketplace: Marketplace,
    topic: string,
  ): { name: string; queue: unknown } =>
    (
      service as unknown as {
        resolveWebhookQueue(
          marketplace: Marketplace,
          topic: string,
        ): { name: string; queue: unknown };
      }
    ).resolveWebhookQueue(marketplace, topic);
  return { resolve, legacy, mercadoLivre, shopee, promotions };
}

describe("WebhooksService | roteamento de filas", () => {
  it("isola Mercado Livre, Shopee e promoções por padrão", () => {
    const { resolve, mercadoLivre, shopee, promotions } = buildService();

    assert.deepEqual(resolve(Marketplace.MERCADO_LIVRE, "orders_v2"), {
      name: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
      queue: mercadoLivre,
    });
    assert.deepEqual(resolve(Marketplace.SHOPEE, "orders_v2"), {
      name: SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST,
      queue: shopee,
    });
    assert.deepEqual(resolve(Marketplace.MERCADO_LIVRE, "public_candidates"), {
      name: SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
      queue: promotions,
    });
  });

  it("usa a fila legada somente se a fila isolada não estiver registrada", () => {
    const { legacy } = buildService();
    const service = new WebhooksService(
      legacy as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
    );
    const resolveWithoutQueues = (
      service as unknown as {
        resolveWebhookQueue(
          marketplace: Marketplace,
          topic: string,
        ): { name: string; queue: unknown };
      }
    ).resolveWebhookQueue.bind(service);

    assert.deepEqual(
      resolveWithoutQueues(Marketplace.MERCADO_LIVRE, "public_candidates"),
      { name: SYNC_QUEUES.WEBHOOK_INGEST, queue: legacy },
    );
    assert.deepEqual(resolveWithoutQueues(Marketplace.SHOPEE, "orders_v2"), {
      name: SYNC_QUEUES.WEBHOOK_INGEST,
      queue: legacy,
    });
  });

  it("enfileira uma entrega Shopee diretamente na fila isolada", async () => {
    const callbackUrl = "https://app.orbmetrics.example/webhooks/shopee";
    const partnerKey = "shopee-partner-key";
    const body = {
      code: 3,
      timestamp: 1_788_510_000,
      shop_id: 123456,
      data: { ordersn: "ORDER-1" },
    };
    const rawBody = Buffer.from(JSON.stringify(body));
    const queueCalls: Parameters<QueueAdd>[] = [];
    process.env.SHOPEE_PUSH_CALLBACK_URL = callbackUrl;
    process.env.SHOPEE_PUSH_PARTNER_KEY = partnerKey;

    const service = new WebhooksService(
      {} as Queue,
      {} as Queue,
      {
        findAllByExternalId: async () => [
          { id: "account-1", userId: "user-1", isActive: true },
        ],
      } as never,
      {
        recordWebhookReceivedSafe: async () => "webhook-log-1",
        updateWebhookStatusSafe: async () => undefined,
      } as never,
      {
        incr: async () => 1,
        setIfAbsentRaw: async () => true,
      } as never,
      {} as Queue,
      {
        add: async (...args: Parameters<QueueAdd>) => {
          queueCalls.push(args);
          return undefined;
        },
      } as Queue,
      {} as Queue,
    );
    const authorization = calculateShopeePushAuthorization({
      callbackUrl,
      rawBody,
      partnerKey,
    });

    const result = await service.handleIncomingWebhook(
      "shopee",
      { requestIp: "127.0.0.1" },
      body,
      { authorization },
      rawBody,
    );

    assert.deepEqual(result, { status: "queued" });
    assert.equal(queueCalls.length, 1);
    assert.equal(queueCalls[0]?.[0], SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST);
    assert.deepEqual(queueCalls[0]?.[1], {
      marketplace: Marketplace.SHOPEE,
      externalUserId: "123456",
      topic: "orders_v2",
      resource: "/orders/ORDER-1",
      providerDeliveryId:
        "shopee:123456:3:1788510000:orders_v2:/orders/ORDER-1",
    });
  });
});

import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Queue } from "bullmq";
import { Marketplace } from "@prisma/client";
import {
  CacheService,
  MarketplaceAccountRepository,
  MarketplaceAuditLogService,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import { WebhooksService } from "@orbmetrics/api/webhooks/webhooks.service";

type QueueAdd = Queue["add"];

describe("WebhooksService Mercado Livre ingress", () => {
  const originalClientId = process.env.ML_CLIENT_ID;

  beforeEach(() => {
    process.env.ML_CLIENT_ID = "2340641950483973";
  });

  afterEach(() => {
    if (originalClientId === undefined) {
      delete process.env.ML_CLIENT_ID;
    } else {
      process.env.ML_CLIENT_ID = originalClientId;
    }
  });

  it("deduplica e enfileira sem consultar o marketplace no request HTTP", async () => {
    const queueCalls: Parameters<QueueAdd>[] = [];
    const receivedLogs: Array<Record<string, unknown>> = [];
    const statusUpdates: Array<Record<string, unknown>> = [];
    const cacheKeys: string[] = [];
    const ingressKeys: string[] = [];

    const service = new WebhooksService(
      {
        add: async (...args: Parameters<QueueAdd>) => {
          queueCalls.push(args);
          return undefined;
        },
      } as unknown as Queue,
      {} as unknown as Queue,
      {
        findAllByExternalId: async () => [
          { id: "account-1", userId: "user-1", isActive: true },
        ],
      } as unknown as MarketplaceAccountRepository,
      {
        recordWebhookReceivedSafe: async (input: Record<string, unknown>) => {
          receivedLogs.push(input);
          return "log-1";
        },
        updateWebhookStatusSafe: async (
          _id: string,
          input: Record<string, unknown>,
        ) => {
          statusUpdates.push(input);
        },
      } as unknown as MarketplaceAuditLogService,
      {
        incr: async (key: string) => {
          ingressKeys.push(key);
          return 1;
        },
        setIfAbsentRaw: async (key: string) => {
          cacheKeys.push(key);
          return true;
        },
      } as unknown as CacheService,
    );

    const result = await service.handleIncomingWebhook(
      "mercado_livre",
      {
        requestIp: "172.18.0.7",
        socketRemoteAddress: "172.18.0.7",
        xForwardedForRaw: "35.245.20.104, 172.71.190.52, 172.18.0.1",
      },
      {
        _id: "delivery-1",
        topic: "items",
        resource: "/items/MLB123",
        user_id: 1103548678,
        application_id: 2340641950483973,
      },
      {},
    );

    assert.deepEqual(result, { status: "queued" });
    assert.equal(receivedLogs[0]?.requestIp, "35.245.20.104");
    assert.deepEqual(ingressKeys.sort(), [
      "webhook:ingress:MERCADO_LIVRE:35.245.20.104",
      "webhook:ingress:MERCADO_LIVRE:__global__",
    ]);
    assert.deepEqual(cacheKeys, ["webhook:delivery:delivery-1"]);
    assert.equal(queueCalls.length, 1);
    assert.equal(queueCalls[0]?.[0], SYNC_QUEUES.WEBHOOK_INGEST);
    assert.deepEqual(queueCalls[0]?.[1], {
      marketplace: Marketplace.MERCADO_LIVRE,
      externalUserId: "1103548678",
      topic: "items",
      resource: "/items/MLB123",
      providerDeliveryId: "delivery-1",
    });
    assert.equal(statusUpdates[statusUpdates.length - 1]?.processingStatus, "queued");
  });

  it("aceita offer id alfanumérico documentado no tópico public_offers", async () => {
    const promotionQueueCalls: Parameters<QueueAdd>[] = [];
    const cacheWrites: Array<{ key: string; ttlSeconds: number }> = [];

    const service = new WebhooksService(
      {
        add: async () => undefined,
      } as unknown as Queue,
      {
        add: async (...args: Parameters<QueueAdd>) => {
          promotionQueueCalls.push(args);
          return undefined;
        },
      } as unknown as Queue,
      {
        findAllByExternalId: async () => [
          { id: "account-1", userId: "user-1", isActive: true },
        ],
      } as unknown as MarketplaceAccountRepository,
      {
        recordWebhookReceivedSafe: async () => "log-1",
        updateWebhookStatusSafe: async () => undefined,
      } as unknown as MarketplaceAuditLogService,
      {
        incr: async () => 1,
        setIfAbsentRaw: async (
          key: string,
          _token: string,
          ttlSeconds: number,
        ) => {
          cacheWrites.push({ key, ttlSeconds });
          return true;
        },
      } as unknown as CacheService,
    );

    const result = await service.handleIncomingWebhook(
      "mercado_livre",
      { requestIp: "35.245.20.104" },
      {
        _id: "delivery-offer-1",
        topic: "public_offers",
        resource: "/seller-promotions/offers/OFFER-MLB5510384618-13339277705",
        user_id: 1103548678,
        application_id: 2340641950483973,
      },
      {},
    );

    assert.deepEqual(result, { status: "queued" });
    assert.equal(promotionQueueCalls.length, 1);
    assert.equal(promotionQueueCalls[0]?.[0], SYNC_QUEUES.PROMOTIONS_RECONCILE);
    assert.deepEqual(promotionQueueCalls[0]?.[1], {
      marketplaceAccountId: "account-1",
      marketplace: Marketplace.MERCADO_LIVRE,
    });
    assert.equal(promotionQueueCalls[0]?.[2]?.delay, 300_000);
    assert.deepEqual(cacheWrites, [
      { key: "webhook:delivery:delivery-offer-1", ttlSeconds: 86_400 },
      {
        key: "webhook:public-offers:refresh:account-1",
        ttlSeconds: 300,
      },
    ]);
  });

  it("coalesce public_offers por conta e não congestiona a fila de webhook", async () => {
    const webhookQueueCalls: Parameters<QueueAdd>[] = [];
    const promotionsQueueCalls: Parameters<QueueAdd>[] = [];
    const statusUpdates: Array<Record<string, unknown>> = [];
    let cacheWrites = 0;
    const service = new WebhooksService(
      {
        add: async (...args: Parameters<QueueAdd>) => {
          webhookQueueCalls.push(args);
          return undefined;
        },
      } as unknown as Queue,
      {
        add: async (...args: Parameters<QueueAdd>) => {
          promotionsQueueCalls.push(args);
          return undefined;
        },
      } as unknown as Queue,
      {
        findAllByExternalId: async () => [
          { id: "account-1", userId: "user-1", isActive: true },
        ],
      } as unknown as MarketplaceAccountRepository,
      {
        recordWebhookReceivedSafe: async () => "log-1",
        updateWebhookStatusSafe: async (
          _id: string,
          input: Record<string, unknown>,
        ) => {
          statusUpdates.push(input);
        },
      } as unknown as MarketplaceAuditLogService,
      {
        incr: async () => 1,
        setIfAbsentRaw: async () => {
          cacheWrites += 1;
          return cacheWrites === 1;
        },
      } as unknown as CacheService,
    );

    const result = await service.handleIncomingWebhook(
      "mercado_livre",
      { requestIp: "35.245.20.104" },
      {
        _id: "delivery-offer-coalesced",
        topic: "public_offers",
        resource: "/seller-promotions/offers/OFFER-MLB5510384618-13339277706",
        user_id: 1103548678,
        application_id: 2340641950483973,
      },
      {},
    );

    assert.deepEqual(result, {
      status: "ignored",
      reason: "coalesced_public_offers",
    });
    assert.equal(webhookQueueCalls.length, 0);
    assert.equal(promotionsQueueCalls.length, 0);
    assert.equal(
      statusUpdates[statusUpdates.length - 1]?.processingError,
      "coalesced_public_offers",
    );
  });

  it("libera os dois dedupes se o enqueue do reconcile de public_offers falhar", async () => {
    const released: Array<[string, string]> = [];
    const service = new WebhooksService(
      {
        add: async () => undefined,
      } as unknown as Queue,
      {
        add: async () => {
          throw new Error("promotions queue unavailable");
        },
      } as unknown as Queue,
      {
        findAllByExternalId: async () => [
          { id: "account-1", userId: "user-1", isActive: true },
        ],
      } as unknown as MarketplaceAccountRepository,
      {
        recordWebhookReceivedSafe: async () => "log-1",
        updateWebhookStatusSafe: async () => undefined,
      } as unknown as MarketplaceAuditLogService,
      {
        incr: async () => 1,
        setIfAbsentRaw: async () => true,
        deleteIfMatchesRaw: async (key: string, token: string) => {
          released.push([key, token]);
          return true;
        },
      } as unknown as CacheService,
    );

    await assert.rejects(
      service.handleIncomingWebhook(
        "mercado_livre",
        { requestIp: "35.245.20.104" },
        {
          _id: "delivery-offer-failed",
          topic: "public_offers",
          resource: "/seller-promotions/offers/OFFER-MLB5510384618-13339277707",
          user_id: 1103548678,
          application_id: 2340641950483973,
        },
        {},
      ),
      /promotions queue unavailable/,
    );

    assert.equal(released.length, 2);
    assert.equal(released[0]?.[0], "webhook:delivery:delivery-offer-failed");
    assert.equal(released[1]?.[0], "webhook:public-offers:refresh:account-1");
  });

  it("persiste a falha não-Error do reconcile de public_offers sem mascará-la", async () => {
    const statusUpdates: Array<Record<string, unknown>> = [];
    const service = new WebhooksService(
      {
        add: async () => undefined,
      } as unknown as Queue,
      {
        add: async () => {
          throw "promotions queue unavailable";
        },
      } as unknown as Queue,
      {
        findAllByExternalId: async () => [
          { id: "account-1", userId: "user-1", isActive: true },
        ],
      } as unknown as MarketplaceAccountRepository,
      {
        recordWebhookReceivedSafe: async () => "log-1",
        updateWebhookStatusSafe: async (
          _id: string,
          input: Record<string, unknown>,
        ) => {
          statusUpdates.push(input);
        },
      } as unknown as MarketplaceAuditLogService,
      {
        incr: async () => 1,
        setIfAbsentRaw: async () => true,
        deleteIfMatchesRaw: async () => true,
      } as unknown as CacheService,
    );

    await assert.rejects(
      service.handleIncomingWebhook(
        "mercado_livre",
        { requestIp: "35.245.20.104" },
        {
          _id: "delivery-offer-non-error",
          topic: "public_offers",
          resource: "/seller-promotions/offers/OFFER-MLB5510384618-13339277708",
          user_id: 1103548678,
          application_id: 2340641950483973,
        },
        {},
      ),
      (error: unknown) => error === "promotions queue unavailable",
    );

    assert.equal(
      statusUpdates[statusUpdates.length - 1]?.processingError,
      "promotions queue unavailable",
    );
  });

  it("descarta delivery duplicada antes de adicionar outro job", async () => {
    let queueAdds = 0;

    const service = new WebhooksService(
      {
        add: async () => {
          queueAdds += 1;
          return undefined;
        },
      } as unknown as Queue,
      {} as unknown as Queue,
      {
        findAllByExternalId: async () => [
          { id: "account-1", userId: "user-1", isActive: true },
        ],
      } as unknown as MarketplaceAccountRepository,
      {
        recordWebhookReceivedSafe: async () => "log-1",
        updateWebhookStatusSafe: async () => undefined,
      } as unknown as MarketplaceAuditLogService,
      {
        incr: async () => 1,
        setIfAbsentRaw: async () => false,
      } as unknown as CacheService,
    );

    const result = await service.handleIncomingWebhook(
      "mercado_livre",
      { requestIp: "35.245.20.104" },
      {
        _id: "delivery-duplicated",
        topic: "items",
        resource: "/items/MLB123",
        user_id: 1103548678,
        application_id: 2340641950483973,
      },
      {},
    );

    assert.deepEqual(result, {
      status: "ignored",
      reason: "duplicate_delivery",
    });
    assert.equal(queueAdds, 0);
  });

  it("ignora webhook de marketplace suspenso por billing sem enfileirar", async () => {
    let queueAdds = 0;
    let dedupeWrites = 0;
    const statusUpdates: Array<Record<string, unknown>> = [];
    const service = new WebhooksService(
      {
        add: async () => {
          queueAdds += 1;
          return undefined;
        },
      } as unknown as Queue,
      {} as unknown as Queue,
      {
        findAllByExternalId: async () => [
          {
            id: "account-suspended",
            userId: "user-1",
            isActive: false,
            billingSuspendedAt: new Date("2026-07-18T21:00:00.000Z"),
          },
        ],
      } as unknown as MarketplaceAccountRepository,
      {
        recordWebhookReceivedSafe: async () => "log-1",
        updateWebhookStatusSafe: async (
          _id: string,
          input: Record<string, unknown>,
        ) => {
          statusUpdates.push(input);
        },
      } as unknown as MarketplaceAuditLogService,
      {
        incr: async () => 1,
        setIfAbsentRaw: async () => {
          dedupeWrites += 1;
          return true;
        },
      } as unknown as CacheService,
    );

    const result = await service.handleIncomingWebhook(
      "mercado_livre",
      { requestIp: "35.245.20.104" },
      {
        _id: "delivery-suspended",
        topic: "items",
        resource: "/items/MLB123",
        user_id: 1103548678,
        application_id: 2340641950483973,
      },
      {},
    );

    assert.deepEqual(result, {
      status: "ignored",
      reason: "billing_suspended",
    });
    assert.equal(queueAdds, 0);
    assert.equal(dedupeWrites, 0);
    assert.equal(
      statusUpdates[statusUpdates.length - 1]?.processingError,
      "billing_suspended",
    );
  });

  it("libera a deduplicação quando o enqueue falha", async () => {
    const released: Array<[string, string]> = [];

    const service = new WebhooksService(
      {
        add: async () => {
          throw new Error("redis unavailable");
        },
      } as unknown as Queue,
      {} as unknown as Queue,
      {
        findAllByExternalId: async () => [
          { id: "account-1", userId: "user-1", isActive: true },
        ],
      } as unknown as MarketplaceAccountRepository,
      {
        recordWebhookReceivedSafe: async () => "log-1",
        updateWebhookStatusSafe: async () => undefined,
      } as unknown as MarketplaceAuditLogService,
      {
        incr: async () => 1,
        setIfAbsentRaw: async () => true,
        deleteIfMatchesRaw: async (key: string, token: string) => {
          released.push([key, token]);
          return true;
        },
      } as unknown as CacheService,
    );

    await assert.rejects(
      service.handleIncomingWebhook(
        "mercado_livre",
        { requestIp: "35.245.20.104" },
        {
          _id: "delivery-failed",
          topic: "items",
          resource: "/items/MLB123",
          user_id: 1103548678,
          application_id: 2340641950483973,
        },
        {},
      ),
      /redis unavailable/,
    );

    assert.equal(released.length, 1);
    assert.equal(released[0]?.[0], "webhook:delivery:delivery-failed");
    assert.ok(released[0]?.[1]);
  });
});

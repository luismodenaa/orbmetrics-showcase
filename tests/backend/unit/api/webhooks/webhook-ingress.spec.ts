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

interface WebhookHarnessOptions {
  dedupeAcquired?: boolean;
  enqueueError?: Error;
}

function createWebhookHarness(options: WebhookHarnessOptions = {}) {
  const queueCalls: Parameters<QueueAdd>[] = [];
  const acquired: Array<{ key: string; token: string; ttlSeconds: number }> =
    [];
  const released: Array<{ key: string; token: string }> = [];

  const service = new WebhooksService(
    {
      add: async (...args: Parameters<QueueAdd>) => {
        queueCalls.push(args);
        if (options.enqueueError) throw options.enqueueError;
        return undefined;
      },
    } as unknown as Queue,
    {} as unknown as Queue,
    {
      findAllByExternalId: async () => [
        {
          id: "account-1",
          userId: "user-1",
          isActive: true,
        },
      ],
    } as unknown as MarketplaceAccountRepository,
    {
      recordWebhookReceivedSafe: async () => "audit-log-1",
      updateWebhookStatusSafe: async () => undefined,
    } as unknown as MarketplaceAuditLogService,
    {
      incr: async () => 1,
      setIfAbsentRaw: async (
        key: string,
        token: string,
        ttlSeconds: number,
      ) => {
        acquired.push({ key, token, ttlSeconds });
        return options.dedupeAcquired ?? true;
      },
      deleteIfMatchesRaw: async (key: string, token: string) => {
        released.push({ key, token });
        return true;
      },
    } as unknown as CacheService,
  );

  return { service, queueCalls, acquired, released };
}

function webhookPayload(deliveryId: string) {
  return {
    _id: deliveryId,
    topic: "items",
    resource: "/items/MLB123",
    user_id: 1103548678,
    application_id: 2340641950483973,
  };
}

describe("INT-002 | idempotência do ingress de webhook", () => {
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

  it("adquire dedupe antes de enfileirar uma única entrega", async () => {
    const harness = createWebhookHarness();

    const result = await harness.service.handleIncomingWebhook(
      "mercado_livre",
      { requestIp: "35.245.20.104" },
      webhookPayload("delivery-1"),
      {},
    );

    assert.deepEqual(result, { status: "queued" });
    assert.equal(harness.acquired.length, 1);
    assert.equal(harness.acquired[0]?.key, "webhook:delivery:delivery-1");
    assert.ok(harness.acquired[0]?.token);
    assert.equal(harness.queueCalls.length, 1);
    assert.equal(harness.queueCalls[0]?.[0], SYNC_QUEUES.WEBHOOK_INGEST);
    assert.deepEqual(harness.queueCalls[0]?.[1], {
      marketplace: Marketplace.MERCADO_LIVRE,
      externalUserId: "1103548678",
      topic: "items",
      resource: "/items/MLB123",
      providerDeliveryId: "delivery-1",
    });
  });

  it("descarta delivery repetida sem criar outro job", async () => {
    const harness = createWebhookHarness({ dedupeAcquired: false });

    const result = await harness.service.handleIncomingWebhook(
      "mercado_livre",
      { requestIp: "35.245.20.104" },
      webhookPayload("delivery-duplicated"),
      {},
    );

    assert.deepEqual(result, {
      status: "ignored",
      reason: "duplicate_delivery",
    });
    assert.equal(harness.queueCalls.length, 0);
    assert.equal(harness.released.length, 0);
  });

  it("se o enqueue falha, libera somente o dedupe adquirido pela request", async () => {
    const enqueueError = new Error("queue unavailable");
    const harness = createWebhookHarness({ enqueueError });

    await assert.rejects(
      harness.service.handleIncomingWebhook(
        "mercado_livre",
        { requestIp: "35.245.20.104" },
        webhookPayload("delivery-failed"),
        {},
      ),
      (error: unknown) => error === enqueueError,
    );

    assert.equal(harness.acquired.length, 1);
    assert.deepEqual(harness.released, [
      {
        key: harness.acquired[0]!.key,
        token: harness.acquired[0]!.token,
      },
    ]);
  });
});

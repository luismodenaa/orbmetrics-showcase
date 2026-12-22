import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { SYNC_QUEUES } from "@orbmetrics/core";
import {
  MercadoLivreWebhookProcessor,
  PromotionsWebhookProcessor,
  ShopeeWebhookProcessor,
} from "@orbmetrics/workers/sync/processors/marketplace-webhook.processor";
import { SyncDispatchService } from "@orbmetrics/workers/sync/sync-dispatch.service";
import { SyncModule } from "@orbmetrics/workers/sync/sync.module";

function dependencies() {
  const dispatches: unknown[][] = [];
  const events: Array<Record<string, unknown>> = [];
  const args = [
    {
      syncResourceByExternalUser: async (...values: unknown[]) => {
        dispatches.push(values);
      },
    },
    {
      recordSafe: async (event: Record<string, unknown>) => {
        events.push(event);
      },
    },
    {
      resolveManualFailureIfPresent: async () => undefined,
      handleAccountActionRequired: async () => false,
      reportTerminalJobFailure: async () => undefined,
    },
    {
      findAllByExternalId: async () => [
        {
          id: "account-1",
          userId: "user-1",
          isActive: true,
          actionRequiredReason: null,
        },
      ],
    },
    { startSafe: async () => null },
  ] as const;
  return { args, dispatches, events };
}

describe("processors isolados de webhook", () => {
  it("registra os três processors isolados no módulo de sync", () => {
    const providers = Reflect.getMetadata(
      "providers",
      SyncModule,
    ) as unknown[];

    assert.ok(providers.includes(MercadoLivreWebhookProcessor));
    assert.ok(providers.includes(ShopeeWebhookProcessor));
    assert.ok(providers.includes(PromotionsWebhookProcessor));
  });

  it("inicia todas as filas isoladas com concorrência padrão um", () => {
    for (const processor of [
      MercadoLivreWebhookProcessor,
      ShopeeWebhookProcessor,
      PromotionsWebhookProcessor,
    ]) {
      const metadata = Reflect.getMetadata(
        "bullmq:worker_metadata",
        processor,
      ) as { concurrency?: number };

      assert.equal(metadata.concurrency, 1);
    }
  });

  it("mantém um processor por fila e propaga a identidade da fila", async () => {
    const { args, dispatches, events } = dependencies();
    const constructorArgs = args as unknown as ConstructorParameters<
      typeof MercadoLivreWebhookProcessor
    >;
    const processors = [
      new MercadoLivreWebhookProcessor(...constructorArgs),
      new ShopeeWebhookProcessor(...constructorArgs),
      new PromotionsWebhookProcessor(...constructorArgs),
    ];
    assert.equal(processors.length, 3);

    await processors[0].process({
      id: "job-1",
      queueName: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
      data: {
        marketplace: Marketplace.MERCADO_LIVRE,
        externalUserId: "seller-1",
        topic: "items",
        resource: "/items/MLB1",
        providerDeliveryId: "delivery-1",
      },
      attemptsMade: 0,
      opts: { attempts: 3 },
    } as never);

    assert.equal(dispatches.length, 1);
    assert.deepEqual(dispatches[0]?.[4], {
      providerDeliveryId: "delivery-1",
      queueName: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
    });
    assert.ok(
      events.every(
        (event) => event.queueName === SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
      ),
    );

    await processors[0].process({
      id: "job-2",
      queueName: "",
      data: {
        marketplace: Marketplace.MERCADO_LIVRE,
        externalUserId: "seller-1",
        topic: "items",
        resource: "/items/MLB2",
      },
      attemptsMade: 0,
      opts: { attempts: 3 },
    } as never);

    assert.deepEqual(dispatches[1]?.[4], {
      providerDeliveryId: undefined,
      queueName: SYNC_QUEUES.WEBHOOK_INGEST,
    });
  });

  it("registra a fila isolada em todos os eventos do dispatch", async () => {
    const events: Array<Record<string, unknown>> = [];
    const account = {
      id: "account-1",
      userId: "user-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      isActive: true,
      hasProductAds: false,
      advertiserId: null,
    };
    const service = new SyncDispatchService(
      {
        findAllByExternalId: async () => [account],
        update: async () => account,
      } as never,
      { delPattern: async () => undefined, del: async () => undefined } as never,
      { buildSnapshotsForAccount: async () => undefined } as never,
      {
        recordSafe: async (event: Record<string, unknown>) => {
          events.push(event);
        },
      } as never,
      { syncSingleOrder: async () => true } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.syncResourceByExternalUser(
      "seller-1",
      Marketplace.MERCADO_LIVRE,
      "orders_v2",
      "/orders/ORDER-1",
      { queueName: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST },
    );
    await service.syncResourceByExternalUser(
      "seller-1",
      Marketplace.MERCADO_LIVRE,
      "orders_v2",
      "/orders/ORDER-2",
    );

    assert.deepEqual(
      events.slice(0, 3).map((event) => event.queueName),
      Array(3).fill(SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST),
    );
    assert.deepEqual(
      events.slice(3, 6).map((event) => event.queueName),
      Array(3).fill(SYNC_QUEUES.WEBHOOK_INGEST),
    );
  });
});

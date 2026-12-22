import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { SYNC_QUEUES } from "@orbmetrics/core";
import { AdminModule } from "@orbmetrics/api/admin/admin.module";
import { AdminService } from "@orbmetrics/api/admin/admin.service";
import { PrivacyModule } from "@orbmetrics/api/privacy/privacy.module";
import { PrivacyService } from "@orbmetrics/api/privacy/privacy.service";

const isolatedQueueNames = [
  SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
  SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST,
  SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
];

function queueProviderTokens(module: unknown): string[] {
  const imports = Reflect.getMetadata(MODULE_METADATA.IMPORTS, module) as Array<{
    providers?: unknown[];
  }>;
  return imports.flatMap(
    (entry) =>
      entry.providers?.flatMap((provider) => {
        if (
          typeof provider !== "object" ||
          provider === null ||
          !("provide" in provider)
        ) {
          return [];
        }
        return [String(provider.provide)];
      }) ?? [],
  );
}

describe("filas isoladas de webhook | superfícies operacionais", () => {
  it("registra as filas isoladas nos módulos admin e privacidade", () => {
    for (const module of [AdminModule, PrivacyModule]) {
      const tokens = queueProviderTokens(module);
      for (const name of isolatedQueueNames) {
        assert.ok(tokens.includes(`BullQueue_${name}`));
      }
    }
  });

  it("expõe as filas no painel administrativo quando registradas", () => {
    const service = Object.create(AdminService.prototype) as AdminService;
    Object.assign(service as object, {
      webhookQueue: { marker: "legacy" },
      mercadoLivreWebhookQueue: { marker: "ml" },
      shopeeWebhookQueue: { marker: "shopee" },
      promotionsWebhookQueue: { marker: "promotions" },
    });

    const queues = (
      service as unknown as {
        listManagedQueues(): Array<{ name: string }>;
      }
    ).listManagedQueues();
    const map = (service as unknown as { queueMap: Record<string, unknown> })
      .queueMap;

    assert.deepEqual(
      queues
        .map(({ name }) => name)
        .filter((name) => isolatedQueueNames.includes(name as never)),
      isolatedQueueNames,
    );
    for (const name of isolatedQueueNames) assert.ok(map[name]);
  });

  it("mantém compatibilidade administrativa sem as filas opcionais", () => {
    const service = Object.create(AdminService.prototype) as AdminService;
    Object.assign(service as object, { webhookQueue: { marker: "legacy" } });

    const map = (service as unknown as { queueMap: Record<string, unknown> })
      .queueMap;

    assert.ok(map[SYNC_QUEUES.WEBHOOK_INGEST]);
    for (const name of isolatedQueueNames) assert.equal(map[name], undefined);
    const queues = (
      service as unknown as {
        listManagedQueues(): Array<{ name: string }>;
      }
    ).listManagedQueues();
    assert.ok(queues.every(({ name }) => !isolatedQueueNames.includes(name as never)));
  });

  it("atribui as filas opcionais nos construtores durante o rollout", () => {
    const adminQueues = [{ marker: "ml" }, { marker: "shopee" }, { marker: "promo" }];
    const adminDependencies = Array.from(
      { length: AdminService.length },
      () => undefined,
    );
    adminDependencies.splice(-3, 3, ...adminQueues);
    const admin = Reflect.construct(
      AdminService,
      adminDependencies,
    ) as AdminService;
    const privacyQueues = [
      { marker: "ml" },
      { marker: "shopee" },
      { marker: "promo" },
    ];
    const privacyDependencies = Array.from(
      { length: PrivacyService.length },
      () => undefined,
    );
    privacyDependencies.splice(-3, 3, ...privacyQueues);
    const privacy = Reflect.construct(
      PrivacyService,
      privacyDependencies,
    ) as PrivacyService;

    assert.equal(
      (admin as unknown as { mercadoLivreWebhookQueue: unknown })
        .mercadoLivreWebhookQueue,
      adminQueues[0],
    );
    assert.equal(
      (privacy as unknown as { promotionsWebhookQueue: unknown })
        .promotionsWebhookQueue,
      privacyQueues[2],
    );
  });

  it("contabiliza processados somente para filas de webhook", async () => {
    const countCalls: Array<Record<string, unknown>> = [];
    const queue = {
      getJobCounts: async () => ({}),
      getActive: async () => [],
      getDelayed: async () => [],
      getFailed: async () => [],
    };
    const service = Object.create(AdminService.prototype) as AdminService;
    Object.assign(service as object, {
      listManagedQueues: () => [
        { name: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST, queue },
        { name: SYNC_QUEUES.SCHEDULER, queue },
      ],
      syncEventService: {
        countForAdmin: async (input: Record<string, unknown>) => {
          countCalls.push(input);
          return 7;
        },
      },
    });

    const result = await service.getQueues();

    assert.equal(countCalls.length, 1);
    assert.equal(
      countCalls[0]?.queueName,
      SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
    );
    assert.equal(result.queues[0]?.processedLast24h, 7);
    assert.equal(result.queues[1]?.processedLast24h, null);
  });

  it("classifica todas as filas isoladas como origem webhook", () => {
    const service = Object.create(AdminService.prototype) as AdminService;
    const internals = service as unknown as {
      inferJobPhase(queueName: string, data: Record<string, unknown>): string;
      inferJobSource(queueName: string): string;
      inferParentContext(queueName: string, job: Record<string, unknown>): string;
    };

    for (const queueName of isolatedQueueNames) {
      assert.equal(internals.inferJobSource(queueName), "webhook");
      assert.equal(internals.inferJobPhase(queueName, {}), "webhook_ingest");
      assert.equal(
        internals.inferParentContext(queueName, {}),
        "enfileirado por webhook",
      );
    }
  });

  it("inclui as filas no expurgo LGPD e tolera rollout anterior", () => {
    const service = Object.create(PrivacyService.prototype) as PrivacyService;
    Object.assign(service as object, {
      webhookQueue: { marker: "legacy" },
      mercadoLivreWebhookQueue: { marker: "ml" },
      shopeeWebhookQueue: { marker: "shopee" },
      promotionsWebhookQueue: { marker: "promotions" },
    });
    const syncQueues = () =>
      (
        service as unknown as {
          syncQueues(): Array<{ name: string }>;
        }
      ).syncQueues();

    assert.deepEqual(
      syncQueues()
        .slice(1, 4)
        .map(({ name }) => name),
      isolatedQueueNames,
    );

    Object.assign(service as object, {
      mercadoLivreWebhookQueue: undefined,
      shopeeWebhookQueue: undefined,
      promotionsWebhookQueue: undefined,
    });
    assert.equal(syncQueues()[0]?.name, SYNC_QUEUES.WEBHOOK_INGEST);
    assert.equal(syncQueues().length, 19);
  });
});

import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { SYNC_QUEUES } from "@orbmetrics/core";
import { WorkerRuntimeConfigService } from "@orbmetrics/workers/sync/schedulers/worker-runtime-config.service";

const originalWorkerRole = process.env.WORKER_ROLE;

afterEach(() => {
  if (originalWorkerRole === undefined) delete process.env.WORKER_ROLE;
  else process.env.WORKER_ROLE = originalWorkerRole;
});

describe("Worker runtime config | limites operacionais", () => {
  it("atribui os processors das filas isoladas no construtor", () => {
    const dependencies = Array.from(
      { length: WorkerRuntimeConfigService.length },
      () => undefined,
    );
    const processors = [{ role: "ml" }, { role: "shopee" }, { role: "promo" }];
    dependencies.splice(12, 3, ...processors);

    const service = Reflect.construct(
      WorkerRuntimeConfigService,
      dependencies,
    ) as WorkerRuntimeConfigService;
    const assigned = service as unknown as {
      mercadoLivreWebhookProcessor: unknown;
      promotionsWebhookProcessor: unknown;
      shopeeWebhookProcessor: unknown;
    };

    assert.equal(assigned.mercadoLivreWebhookProcessor, processors[0]);
    assert.equal(assigned.shopeeWebhookProcessor, processors[1]);
    assert.equal(assigned.promotionsWebhookProcessor, processors[2]);
  });

  it("preserva valor seguro e limita webhook ingest acima de cinco", async () => {
    const applied: number[] = [];
    const warnings: string[] = [];
    const service = Object.create(
      WorkerRuntimeConfigService.prototype,
    ) as WorkerRuntimeConfigService;
    Object.assign(service as object, {
      prisma: {
        queueConfig: {
          findMany: async () => [
            { queueName: SYNC_QUEUES.WEBHOOK_INGEST, concurrency: 3 },
            { queueName: SYNC_QUEUES.WEBHOOK_INGEST, concurrency: 50 },
          ],
        },
        schedulerConfig: { findMany: async () => [] },
      },
      webhookProcessor: {
        updateConcurrency: (value: number) => void applied.push(value),
      },
      syncSchedulerDefinitions: async () => undefined,
      logger: { warn: (message: string) => void warnings.push(message) },
    });

    await (
      service as unknown as { loadAndApplyConfigs(): Promise<unknown> }
    ).loadAndApplyConfigs();

    assert.deepEqual(applied, [3, 5]);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0] ?? "", /limitada de 50 para 5/);
  });

  it("respeita a concorrência configurada no admin para as filas isoladas", async () => {
    const applied = {
      ml: [] as number[],
      shopee: [] as number[],
      promo: [] as number[],
    };
    const service = Object.create(
      WorkerRuntimeConfigService.prototype,
    ) as WorkerRuntimeConfigService;
    Object.assign(service as object, {
      prisma: {
        queueConfig: {
          findMany: async () => [
            {
              queueName: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
              concurrency: 12,
            },
            { queueName: SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST, concurrency: 8 },
            {
              queueName: SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
              concurrency: 6,
            },
            { queueName: SYNC_QUEUES.ONBOARDING_CORE, concurrency: 2 },
          ],
        },
        schedulerConfig: { findMany: async () => [] },
      },
      mercadoLivreWebhookProcessor: {
        updateConcurrency: (value: number) => void applied.ml.push(value),
      },
      shopeeWebhookProcessor: {
        updateConcurrency: (value: number) => void applied.shopee.push(value),
      },
      promotionsWebhookProcessor: {
        updateConcurrency: (value: number) => void applied.promo.push(value),
      },
      onboardingProcessor: { updateConcurrency: () => undefined },
      syncSchedulerDefinitions: async () => undefined,
    });

    await (
      service as unknown as { loadAndApplyConfigs(): Promise<unknown> }
    ).loadAndApplyConfigs();

    assert.deepEqual(applied, { ml: [12], shopee: [8], promo: [6] });
  });

  it("heavy atualiza apenas filas e não sincroniza schedulers", async () => {
    process.env.WORKER_ROLE = "heavy";
    const manageSchedulerValues: boolean[] = [];
    const service = Object.create(
      WorkerRuntimeConfigService.prototype,
    ) as WorkerRuntimeConfigService;
    Object.assign(service as object, {
      loadAndApplyConfigs: async (manageSchedulers: boolean) => {
        manageSchedulerValues.push(manageSchedulers);
      },
      executionRunner: {
        runConditionally: async () => {
          throw new Error("scheduler runner não deveria ser chamado");
        },
      },
    });

    await service.applyConfigsFromDb();

    assert.deepEqual(manageSchedulerValues, [false]);
  });

  it("carrega somente configurações de fila quando schedulers não pertencem ao role", async () => {
    const service = Object.create(
      WorkerRuntimeConfigService.prototype,
    ) as WorkerRuntimeConfigService;
    Object.assign(service as object, {
      prisma: {
        queueConfig: { findMany: async () => [] },
        schedulerConfig: {
          findMany: async () => {
            throw new Error("scheduler config não deveria ser consultada");
          },
        },
      },
      syncSchedulerDefinitions: async () => {
        throw new Error("schedulers não deveriam ser sincronizados");
      },
    });

    const result = await (
      service as unknown as {
        loadAndApplyConfigs(manageSchedulers: boolean): Promise<{
          metadata: { schedulerConfigs: number };
        }>;
      }
    ).loadAndApplyConfigs(false);

    assert.equal(result.metadata.schedulerConfigs, 0);
  });

  it("propaga e captura falha ao carregar filas do role heavy", async () => {
    process.env.WORKER_ROLE = "heavy";
    const service = Object.create(
      WorkerRuntimeConfigService.prototype,
    ) as WorkerRuntimeConfigService;
    Object.assign(service as object, {
      loadAndApplyConfigs: async () => {
        throw new Error("database unavailable");
      },
    });

    await assert.rejects(service.applyConfigsFromDb(), /database unavailable/);
  });
});

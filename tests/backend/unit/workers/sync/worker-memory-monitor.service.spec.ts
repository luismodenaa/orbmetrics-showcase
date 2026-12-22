import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { WorkerMemoryMonitorService } from "@orbmetrics/workers/sync/services/worker-memory-monitor.service";

const ENV_NAMES = [
  "WORKER_HEAP_MONITOR_ENABLED",
  "WORKER_HEAP_SAMPLE_INTERVAL_SECONDS",
  "WORKER_HEAP_ALERT_THRESHOLD_PERCENT",
  "WORKER_HEAP_RECOVERY_THRESHOLD_PERCENT",
  "WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES",
  "WORKER_HEAP_ALERT_COOLDOWN_SECONDS",
  "WORKER_ROLE",
  "APP_VERSION",
] as const;
const originalEnv = Object.fromEntries(
  ENV_NAMES.map((name) => [name, process.env[name]]),
);

afterEach(() => {
  for (const name of ENV_NAMES) {
    const value = originalEnv[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function buildService(options?: {
  emptyQueueCounts?: boolean;
  lockAcquired?: boolean;
  lockFails?: boolean;
  notificationFails?: boolean;
  optionalQueuesMissing?: boolean;
  queueFails?: boolean;
}) {
  const alerts: Array<Record<string, unknown>> = [];
  const lockCalls: unknown[][] = [];
  const counts = { active: 1, waiting: 2, delayed: 3, failed: 4 };
  const queue = {
    getJobCounts: async () => {
      if (options?.queueFails) throw new Error("redis unavailable");
      return options?.emptyQueueCounts ? {} : counts;
    },
  };
  const service = new WorkerMemoryMonitorService(
    {
      sendDiscordAlert: async (alert: Record<string, unknown>) => {
        alerts.push(alert);
        if (options?.notificationFails) throw new Error("discord unavailable");
      },
    } as never,
    {
      setIfAbsentRaw: async (...args: unknown[]) => {
        lockCalls.push(args);
        if (options?.lockFails) throw new Error("redis unavailable");
        return options?.lockAcquired ?? true;
      },
    } as never,
    queue as never,
    queue as never,
    options?.optionalQueuesMissing ? undefined : (queue as never),
    options?.optionalQueuesMissing ? undefined : (queue as never),
    options?.optionalQueuesMissing ? undefined : (queue as never),
  );
  return { service, alerts, lockCalls };
}

describe("WorkerMemoryMonitorService", () => {
  it("confirma duas amostras altas, deduplica e envia contexto operacional", async () => {
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "0.000001";
    process.env.WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES = "2";
    process.env.WORKER_HEAP_ALERT_COOLDOWN_SECONDS = "123";
    process.env.WORKER_ROLE = "heavy";
    process.env.APP_VERSION = "image-sha";
    const { service, alerts, lockCalls } = buildService();

    await service.sampleSafe();
    assert.equal(alerts.length, 0);
    await service.sampleSafe();
    assert.equal(alerts.length, 1);
    await service.sampleSafe();

    assert.equal(alerts.length, 1);
    assert.equal(lockCalls.length, 1);
    assert.match(String(lockCalls[0]?.[0]), /:heavy$/);
    assert.equal(lockCalls[0]?.[2], 123);
    assert.deepEqual(
      { channel: alerts[0]?.channel, level: alerts[0]?.level },
      { channel: "critical", level: "critical" },
    );
    assert.match(JSON.stringify(alerts[0]), /role=heavy/);
    assert.match(JSON.stringify(alerts[0]), /version=image-sha/);
    assert.match(JSON.stringify(alerts[0]), /waiting=2/);
  });

  it("mostra somente as filas pertencentes ao worker realtime", async () => {
    process.env.WORKER_ROLE = "realtime";
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "0.000001";
    process.env.WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES = "1";
    const { service, alerts, lockCalls } = buildService();

    await service.sampleSafe();

    const serialized = JSON.stringify(alerts[0]);
    assert.match(serialized, /marketplace\.webhook\.mercadolivre\.ingest/);
    assert.match(serialized, /marketplace\.webhook\.shopee\.ingest/);
    assert.doesNotMatch(serialized, /marketplace\.promotions\.reconcile/);
    assert.match(String(lockCalls[0]?.[0]), /:realtime$/);
  });

  it("não envia quando outro worker possui o cooldown distribuído", async () => {
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "0.000001";
    process.env.WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES = "1";
    const { service, alerts, lockCalls } = buildService({
      lockAcquired: false,
    });

    await service.sampleSafe();

    assert.equal(lockCalls.length, 1);
    assert.equal(alerts.length, 0);
  });

  it("alerta mesmo quando a leitura de filas está indisponível", async () => {
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "0.000001";
    process.env.WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES = "1";
    const { service, alerts } = buildService({ queueFails: true });

    await assert.doesNotReject(service.sampleSafe());
    assert.equal(alerts.length, 1);
    assert.match(JSON.stringify(alerts[0]), /indisponível/);
  });

  it("mantém o alerta local quando o cooldown distribuído falha", async () => {
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "0.000001";
    process.env.WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES = "1";
    const { service, alerts } = buildService({ lockFails: true });

    await assert.doesNotReject(service.sampleSafe());
    assert.equal(alerts.length, 1);
  });

  it("não agenda timer quando o monitor está desabilitado", () => {
    process.env.WORKER_HEAP_MONITOR_ENABLED = "false";
    const { service } = buildService();

    service.onApplicationBootstrap();
    assert.equal((service as unknown as { timer: unknown }).timer, null);
    service.onApplicationShutdown();
  });

  it("agenda o sampler habilitado e cancela o timer no shutdown", () => {
    process.env.WORKER_HEAP_MONITOR_ENABLED = "true";
    process.env.WORKER_HEAP_SAMPLE_INTERVAL_SECONDS = "invalid";
    const { service } = buildService();

    service.onApplicationBootstrap();

    assert.notEqual((service as unknown as { timer: unknown }).timer, null);
    service.onApplicationShutdown();
    assert.equal((service as unknown as { timer: unknown }).timer, null);
  });

  it("rearma abaixo da recuperação e zera amostras na faixa intermediária", async () => {
    const { service, alerts } = buildService();
    const state = service as unknown as {
      alertOpen: boolean;
      consecutiveHighSamples: number;
    };
    state.alertOpen = true;
    state.consecutiveHighSamples = 2;
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "100";
    process.env.WORKER_HEAP_RECOVERY_THRESHOLD_PERCENT = "100";

    await service.sampleSafe();

    assert.equal(state.alertOpen, false);
    assert.equal(state.consecutiveHighSamples, 0);
    process.env.WORKER_HEAP_RECOVERY_THRESHOLD_PERCENT = "0.000001";
    state.consecutiveHighSamples = 2;

    await service.sampleSafe();

    assert.equal(state.consecutiveHighSamples, 0);
    assert.equal(alerts.length, 0);
  });

  it("isola falha do Discord no sampler e usa contexto padrão", async () => {
    delete process.env.WORKER_ROLE;
    delete process.env.APP_VERSION;
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "0.000001";
    process.env.WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES = "invalid";
    const { service, alerts } = buildService({ notificationFails: true });

    await service.sampleSafe();
    await assert.doesNotReject(service.sampleSafe());

    assert.equal(alerts.length, 1);
    assert.match(JSON.stringify(alerts[0]), /role=all/);
    assert.match(JSON.stringify(alerts[0]), /version=unknown/);
  });

  it("normaliza contadores ausentes e usa defaults de configuração", async () => {
    process.env.WORKER_HEAP_MONITOR_ENABLED = "invalid";
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "invalid";
    process.env.WORKER_HEAP_RECOVERY_THRESHOLD_PERCENT = "invalid";
    const { service } = buildService({ emptyQueueCounts: true });

    service.onApplicationBootstrap();
    assert.notEqual((service as unknown as { timer: unknown }).timer, null);
    service.onApplicationShutdown();

    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "0.000001";
    process.env.WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES = "1";
    const { service: alertingService, alerts } = buildService({
      emptyQueueCounts: true,
    });

    await alertingService.sampleSafe();

    assert.equal(alerts.length, 1);
    assert.match(
      JSON.stringify(alerts[0]),
      /active=0, waiting=0, delayed=0, failed=0/,
    );
  });

  it("mantém o alerta útil quando filas opcionais não estão registradas", async () => {
    process.env.WORKER_ROLE = "realtime";
    process.env.WORKER_HEAP_ALERT_THRESHOLD_PERCENT = "0.000001";
    process.env.WORKER_HEAP_ALERT_CONSECUTIVE_SAMPLES = "1";
    const { service, alerts } = buildService({ optionalQueuesMissing: true });

    await service.sampleSafe();

    assert.equal(alerts.length, 1);
    assert.match(JSON.stringify(alerts[0]), /indisponível/);
  });
});

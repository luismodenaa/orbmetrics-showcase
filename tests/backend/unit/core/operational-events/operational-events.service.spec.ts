import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OperationalEventsService } from "@orbmetrics/core/operational-events/operational-events.service";

function createService(options: {
  dedupe?: boolean;
  cacheError?: Error;
  discordError?: Error;
  user?: unknown;
  userError?: Error;
} = {}) {
  const events: any[] = [];
  const alerts: any[] = [];
  const cache = {
    setIfAbsentRaw: async () => {
      if (options.cacheError) throw options.cacheError;
      return options.dedupe ?? true;
    },
  };
  const notification = {
    sendDiscordAlert: async (alert: unknown) => {
      alerts.push(alert);
      if (options.discordError) throw options.discordError;
    },
  };
  const syncEvents = { recordSafe: async (event: unknown) => { events.push(event); } };
  const users = {
    findById: async () => {
      if (options.userError) throw options.userError;
      return options.user === undefined
        ? { id: "user-1", name: "Maria", email: "maria@example.com" }
        : options.user;
    },
  };
  return {
    alerts,
    events,
    service: new OperationalEventsService(cache as never, notification as never, syncEvents as never, users as never),
  };
}

describe("OperationalEventsService", () => {
  it("registra cadastro e conexão nova ou reconectada", async () => {
    const { alerts, events, service } = createService();
    await service.userRegistered({ userId: "user-1" });
    await service.marketplaceConnected({
      userId: "user-1", marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE",
      sellerName: "Loja", isNew: true,
    });
    await service.marketplaceConnected({
      userId: "user-1", marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE",
      isNew: false,
    });
    assert.deepEqual(events.map((event) => event.eventType), [
      "user_registered", "marketplace_connected", "marketplace_connected",
    ]);
    assert.equal(alerts[1].title, "Marketplace conectado");
    assert.equal(alerts[2].title, "Marketplace reconectado");
    assert.equal(alerts[1].fields.some((field: any) => field.name === "Seller"), true);
    assert.equal(alerts[2].fields.some((field: any) => field.name === "Seller"), false);
  });

  it("registra etapas de onboarding e deduplica conclusão", async () => {
    const { alerts, events, service } = createService();
    await service.onboardingCoreRequested({
      userId: "user-1", marketplaceAccountId: "account-1", marketplace: "SHOPEE",
    });
    await service.onboardingHistoryCompleted({
      userId: "user-1", marketplaceAccountId: "account-1", marketplace: "SHOPEE",
      sellerName: "Loja", queueName: "marketplace.onboarding.history",
    });
    assert.equal(events[0].queueName.includes("onboarding"), true);
    assert.equal(events[1].eventType, "onboarding_history_completed");
    assert.equal(alerts.length, 2);

    const duplicate = createService({ dedupe: false });
    await duplicate.service.onboardingHistoryCompleted({
      userId: "user-1", marketplaceAccountId: "account-1", marketplace: "SHOPEE",
      queueName: "history",
    });
    assert.equal(duplicate.events.length, 1);
    assert.equal(duplicate.alerts.length, 0);
  });

  it("publica resumo e backpressure com metadata compacta", async () => {
    const { alerts, events, service } = createService();
    await service.reconcileRunSummary({
      schedulerName: "scheduler.ads.reconcile", queueName: "ads", jobsEnqueued: 2,
      accountsEvaluated: 3, slot: "D-1", metadata: { extra: true, absent: undefined },
    });
    await service.reconcileBackpressureSkipped({
      schedulerName: "scheduler.orders", queueName: "orders", pendingJobs: 100,
      backpressureLimit: 50, metadata: { reason: "pressure" },
    });
    assert.equal(events[0].message, "ads / reconcile executado com sucesso");
    assert.equal(events[0].metadata.absent, undefined);
    assert.equal(events[1].status, "skipped");
    assert.equal(alerts[1].level, "warning");
  });

  it("publica falhas críticas com e sem dedupe customizado", async () => {
    const { alerts, events, service } = createService();
    await service.criticalSchedulerFailure({
      schedulerName: "scheduler.ads", jobId: "job-1", message: "scheduler down",
    });
    await service.criticalIntegrationFailure({
      source: "mercadolivre", message: "provider down", queueName: "sync",
      marketplaceAccountId: "account-1", userId: "user-1", metadata: { endpoint: "items" },
      dedupeKey: "provider-down", dedupeTtlSeconds: 10,
    });
    await service.criticalIntegrationFailure({ source: "redis", message: "cache down" });
    assert.deepEqual(events.map((event) => event.eventType), [
      "scheduler_failed", "critical_integration_failure", "critical_integration_failure",
    ]);
    assert.equal(alerts.every((alert) => alert.level === "critical"), true);
  });

  it("continua quando usuário, dedupe ou Discord falham", async () => {
    const fallback = createService({
      userError: new Error("users unavailable"),
      cacheError: new Error("redis unavailable"),
      discordError: new Error("discord unavailable"),
    });
    await fallback.service.onboardingHistoryCompleted({
      userId: "user-1", marketplaceAccountId: "account-1", marketplace: "MERCADO_LIVRE",
      queueName: "history",
    });
    assert.equal(fallback.events.length, 1);
    assert.equal(fallback.alerts.length, 1);
    assert.deepEqual(fallback.alerts[0].fields.filter((field: any) => field.name.startsWith("User")), [
      { name: "UserId", value: "user-1", inline: true },
    ]);

    const missing = createService({ user: null });
    await missing.service.userRegistered({ userId: "missing" });
    assert.deepEqual(missing.alerts[0].fields, []);
  });
});

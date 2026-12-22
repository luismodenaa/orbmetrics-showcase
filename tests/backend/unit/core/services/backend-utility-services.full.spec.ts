import * as assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import axios from "axios";
import { Marketplace } from "@prisma/client";
import {
  formatSalesDigestLocalTime,
  isValidSalesDigestEveningLocalTime,
  isValidSalesDigestMorningLocalTime,
  normalizeSalesDigestEveningLocalTime,
  normalizeSalesDigestMorningLocalTime,
  salesDigestEveningHourOptions,
  salesDigestMorningHourOptions,
} from "@orbmetrics/core/sales-digest/sales-digest-time";
import { ShopeeProxyService } from "@orbmetrics/core/integrations/shopee/shopee-proxy.service";
import {
  MarketplaceOnboardingStateService,
  ONBOARDING_PHASES,
} from "@orbmetrics/core/marketplace-accounts/marketplace-onboarding-state.service";
import { AdminWebPushService } from "@orbmetrics/core/web-push/admin-web-push.service";

describe("horários do resumo de vendas", () => {
  it("formata opções canônicas de manhã e noite", () => {
    assert.equal(formatSalesDigestLocalTime(5), "05:00");
    assert.deepEqual(salesDigestMorningHourOptions(), [
      "05:00", "06:00", "07:00", "08:00", "09:00", "10:00", "11:00", "12:00",
    ]);
    assert.deepEqual(salesDigestEveningHourOptions(), [
      "17:00", "18:00", "19:00", "20:00", "21:00", "22:00", "23:00",
    ]);
  });

  it("valida limites, minutos e formatos sem aceitar horários ambíguos", () => {
    for (const value of ["05:00", "12:00"]) assert.equal(isValidSalesDigestMorningLocalTime(value), true);
    for (const value of ["04:00", "13:00", "08:01", "8:00", "24:00", "xx:yy"])
      assert.equal(isValidSalesDigestMorningLocalTime(value), false);
    for (const value of ["17:00", "23:00"]) assert.equal(isValidSalesDigestEveningLocalTime(value), true);
    for (const value of ["16:00", "24:00", "20:59", "20", "99:99"])
      assert.equal(isValidSalesDigestEveningLocalTime(value), false);
  });

  it("normaliza ausências e entradas inválidas para os defaults", () => {
    assert.equal(normalizeSalesDigestMorningLocalTime("09:00"), "09:00");
    assert.equal(normalizeSalesDigestMorningLocalTime(null), "08:00");
    assert.equal(normalizeSalesDigestMorningLocalTime("20:00"), "08:00");
    assert.equal(normalizeSalesDigestEveningLocalTime("21:00"), "21:00");
    assert.equal(normalizeSalesDigestEveningLocalTime(undefined), "20:00");
    assert.equal(normalizeSalesDigestEveningLocalTime("08:00"), "20:00");
  });
});

describe("ShopeeProxyService", () => {
  it("audita GET e POST bem-sucedidos, aplicando timeout padrão e explícito", async () => {
    const records: unknown[] = [];
    const audit = { recordApiExchangeSafe: async (entry: unknown) => records.push(entry) };
    const service = new ShopeeProxyService(audit as never);
    const get = mock.method(axios, "get", async () => ({ status: 200, headers: { h: "1" }, data: { ok: true } }) as never);
    const post = mock.method(axios, "post", async () => ({ status: 201, headers: {}, data: { id: 1 } }) as never);
    try {
      await service.get("https://shopee.test/get", { headers: { a: "b" }, params: { p: 1 } }, { requestName: "get_items", marketplaceAccountId: "acc" });
      await service.post("https://shopee.test/post", { x: 1 }, { timeout: 50 });
    } finally {
      get.mock.restore();
      post.mock.restore();
    }

    assert.equal((get.mock.calls[0].arguments[1] as { timeout: number }).timeout, 120_000);
    assert.equal((post.mock.calls[0].arguments[2] as { timeout: number }).timeout, 50);
    assert.deepEqual(records.map((entry) => {
      const value = entry as Record<string, unknown>;
      return [value.marketplace, value.requestName, value.method, value.responseStatus];
    }), [
      [Marketplace.SHOPEE, "get_items", "GET", 200],
      [Marketplace.SHOPEE, "shopee_post", "POST", 201],
    ]);
  });

  it("audita falhas Axios e comuns sem alterar a identidade do erro", async () => {
    const records: Array<Record<string, unknown>> = [];
    const audit = { recordApiExchangeSafe: async (entry: Record<string, unknown>) => records.push(entry) };
    const service = new ShopeeProxyService(audit as never);
    const axiosError = Object.assign(new Error("provider down"), {
      isAxiosError: true,
      code: "ECONNRESET",
      response: { status: 503, headers: { retry: "1" }, data: { error: "down" } },
    });
    const get = mock.method(axios, "get", async () => { throw axiosError; });
    await assert.rejects(
      service.get("https://shopee.test", {}, { requestName: "failure" }),
      (error) => error === axiosError,
    );
    get.mock.restore();

    const plainError = new Error("unexpected");
    const post = mock.method(axios, "post", async () => { throw plainError; });
    await assert.rejects(service.post("https://shopee.test"), (error) => error === plainError);
    post.mock.restore();

    assert.equal(records[0].responseStatus, 503);
    assert.equal(records[0].errorCode, "ECONNRESET");
    assert.equal(records[1].responseStatus, undefined);
    assert.equal(records[1].errorMessage, "unexpected");
  });
});

describe("MarketplaceOnboardingStateService", () => {
  it("inicializa, retoma e reseta estados com checkpoints completos", async () => {
    const calls: Array<[string, unknown]> = [];
    const repository = {
      findByMarketplaceAccountId: mock.fn(async () => null as null | Record<string, unknown>),
      initialize: mock.fn(async (data: unknown) => { calls.push(["initialize", data]); return data; }),
      update: mock.fn(async (id: string, data: unknown) => { calls.push([id, data]); return data; }),
    };
    const service = new MarketplaceOnboardingStateService(repository as never);

    await service.getOrInitialize("acc", Marketplace.MERCADO_LIVRE);
    repository.findByMarketplaceAccountId.mock.mockImplementation(async () => ({ status: "completed", startedAt: null, anchorStartedAt: null }));
    await service.getOrInitialize("acc", Marketplace.MERCADO_LIVRE);
    repository.findByMarketplaceAccountId.mock.mockImplementation(async () => ({ status: "waiting_retry" }));
    await service.resetForFullSync("acc", Marketplace.MERCADO_LIVRE, new Date("2026-08-01T00:00:00Z"));

    assert.equal((calls[0][1] as Record<string, unknown>).marketplaceAccountId, "acc");
    assert.equal((calls[1][1] as Record<string, unknown>).status, "completed");
    assert.deepEqual(
      Object.assign({}, calls[2][1], { lastCheckpointAt: undefined }),
      {
        status: "idle",
        currentPhase: ONBOARDING_PHASES.ORDERS,
        ordersWindowIndex: 0,
        itemsStatusIndex: 0,
        itemsSearchOffset: 0,
        itemIdsBuffer: null,
        itemsMultigetIndex: 0,
        snapshotsCompleted: false,
        adsHistoryBatchIndex: 0,
        adsHistoryCampaignOffset: 0,
        lastErrorPhase: null,
        lastErrorMessage: null,
        rateLimitRetries: 0,
        anchorStartedAt: new Date("2026-08-01T00:00:00Z"),
        startedAt: null,
        lastCheckpointAt: undefined,
        completedAt: null,
      },
    );
  });

  it("delega consultas e todas as transições operacionais", async () => {
    const updates: Array<[string, Record<string, unknown>]> = [];
    const repository = {
      findByMarketplaceAccountId: async () => ({ id: "state" }),
      initialize: async (data: unknown) => data,
      update: async (id: string, data: Record<string, unknown>) => { updates.push([id, data]); return data; },
    };
    const service = new MarketplaceOnboardingStateService(repository as never);
    assert.deepEqual(await service.findByMarketplaceAccountId("acc"), { id: "state" });
    await service.markWaitingRetry("acc", "orders", "limit", 2);
    await service.markRunning("acc");
    await service.markCompleted("acc");
    await service.checkpoint("acc", { currentPhase: "items_search" } as never);
    await service.checkpoint("acc", { lastErrorPhase: "ads", lastErrorMessage: "x" } as never);

    assert.deepEqual(updates.map(([, data]) => data.status), ["waiting_retry", "running", "completed", undefined, undefined]);
    assert.equal(updates[2][1].currentPhase, ONBOARDING_PHASES.DONE);
    assert.equal(updates[3][1].lastErrorPhase, null);
    assert.equal(updates[4][1].lastErrorPhase, "ads");
  });
});

describe("AdminWebPushService", () => {
  const requestId = "123e4567-e89b-42d3-a456-426614174000";

  it("delega listagem e rejeita conteúdo, request e destinatários inválidos", async () => {
    const repository = {
      listAdminUsers: async (input: unknown) => input,
      findExistingUserIds: async (ids: string[]) => ids.slice(0, -1),
      countPushEligibleUsers: async () => 0,
    };
    const service = new AdminWebPushService(repository as never, {} as never);
    assert.deepEqual(await service.listUsers({ page: 1, pageSize: 20 }), { page: 1, pageSize: 20 });

    const base = { userIds: ["u1"], title: "Título", body: "Corpo", requestId };
    for (const input of [
      { ...base, title: " " },
      { ...base, title: "x".repeat(81) },
      { ...base, body: " " },
      { ...base, body: "x".repeat(241) },
      { ...base, userIds: [] },
      { ...base, userIds: Array.from({ length: 201 }, (_, index) => `u${index}`) },
      { ...base, requestId: "invalid" },
    ]) await assert.rejects(service.sendManual("admin", input), /inválidos/);

    await assert.rejects(
      service.sendManual("admin", { ...base, userIds: ["u1", "u2"] }),
      /não existem|elegíveis/,
    );
  });

  it("deduplica, processa lotes e contabiliza entregas e elegibilidade", async () => {
    const calls: string[] = [];
    const ids = Array.from({ length: 12 }, (_, index) => `u${index + 1}`);
    const repository = {
      listAdminUsers: async () => ({ users: [] }),
      findExistingUserIds: async (userIds: string[]) => userIds,
      countPushEligibleUsers: async () => 7,
    };
    const notification = {
      createOnce: async (userId: string, _type: string, title: string, body: string, key: string, data: unknown) => {
        calls.push(userId);
        assert.equal(title, "Título");
        assert.equal(body, "Corpo");
        assert.match(key, new RegExp(`${requestId}:${userId}$`));
        assert.deepEqual(data, { actionUrl: "/dashboard/vendas", requestId });
        return userId !== "u2";
      },
    };
    const service = new AdminWebPushService(repository as never, notification as never);
    const result = await service.sendManual("admin", {
      userIds: [...ids, "u1"],
      title: " Título ",
      body: " Corpo ",
      actionUrl: "/dashboard/vendas",
      requestId,
    });

    assert.deepEqual(calls, ids);
    assert.deepEqual(result, {
      requestId,
      requested: 12,
      notificationsCreated: 11,
      duplicates: 1,
      pushEligible: 7,
      notPushEligible: 5,
    });
  });
});

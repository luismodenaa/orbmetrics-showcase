import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { MarketplaceAuditLogService } from "@orbmetrics/core/audit-logs/marketplace-audit-log.service";

function createService(overrides: Record<string, unknown> = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const repository = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ method, args });
      const value = overrides[method];
      if (value instanceof Error) throw value;
      if (typeof value === "function") return (value as (...values: unknown[]) => unknown)(...args);
      if (value !== undefined) return value;
      if (method === "createWebhookLog") return { id: "log-1" };
      if (method.startsWith("findExpired")) return [];
      if (method.startsWith("delete")) return 0;
      return undefined;
    },
  });
  return { calls, service: new MarketplaceAuditLogService(repository as never) };
}

describe("MarketplaceAuditLogService", () => {
  it("persiste webhook redigindo segredos e normalizando tipos", async () => {
    const { calls, service } = createService();
    const circular: Record<string, unknown> = { safe: true };
    circular.self = circular;
    assert.equal(await service.recordWebhookReceivedSafe({
      marketplace: Marketplace.MERCADO_LIVRE,
      processingStatus: "received",
      requestHeaders: { Authorization: "Bearer secret", nested: { cookie: "session", ok: 1 } },
      requestBody: {
        bigint: 10n,
        date: new Date("2026-08-21T12:00:00.000Z"),
        url: new URL("https://example.com/path"),
        query: new URLSearchParams("a=1"),
        error: new Error("safe failure"),
        buffer: Buffer.from("secret"),
        list: [undefined, "ok"],
        circular,
      },
      processingError: "x".repeat(1_001),
    } as never), "log-1");
    const data = calls[0].args[0] as any;
    assert.equal(data.requestHeaders.Authorization, "[REDACTED]");
    assert.equal(data.requestHeaders.nested.cookie, "[REDACTED]");
    assert.equal(data.requestBody.bigint, "10");
    assert.equal(data.requestBody.date, "2026-08-21T12:00:00.000Z");
    assert.equal(data.requestBody.buffer, "<Buffer 6 bytes>");
    assert.equal(data.requestBody.list[0], null);
    assert.equal(data.requestBody.circular.self, "[Circular]");
    assert.equal(data.processingError.length, 1_003);
  });

  it("tolera falha de persistência e ignora update sem id", async () => {
    const failed = createService({ createWebhookLog: new Error("db unavailable") });
    assert.equal(await failed.service.recordWebhookReceivedSafe({ processingStatus: "failed" } as never), null);

    const { calls, service } = createService({ updateWebhookLog: new Error("db unavailable") });
    await service.updateWebhookStatusSafe(null, { processingStatus: "ignored" } as never);
    await service.updateWebhookStatusSafe("log-1", {
      processingStatus: "failed",
      processingError: "failure",
    } as never);
    assert.equal(calls.filter((call) => call.method === "updateWebhookLog").length, 1);
  });

  it("registra exchanges de sucesso e erro com retenções distintas", async () => {
    const { calls, service } = createService();
    await service.recordApiExchangeSafe({
      marketplace: Marketplace.MERCADO_LIVRE,
      requestName: "success",
      method: "GET",
      url: "https://api/items",
      responseStatus: 200,
      requestQuery: { token: "secret", q: "safe" },
      responseBody: { access_token: "secret", value: true },
    });
    await service.recordApiExchangeSafe({
      marketplace: Marketplace.SHOPEE,
      requestName: "error",
      method: "POST",
      url: "https://api/items",
      responseStatus: 500,
      errorMessage: null,
    });
    const [success, error] = calls.map((call) => call.args[0] as any);
    assert.equal(success.requestQuery.token, "[REDACTED]");
    assert.equal(success.responseBody.access_token, "[REDACTED]");
    const retentionDays = Math.round((error.expiresAt.getTime() - success.expiresAt.getTime()) / 86_400_000);
    assert.equal(retentionDays, 23);

    const failed = createService({ createApiExchangeLog: new Error("db") });
    await failed.service.recordApiExchangeSafe({
      marketplace: Marketplace.MERCADO_LIVRE,
      requestName: "safe",
      method: "GET",
      url: "https://api",
    });
  });

  it("trunca JSON grande e suporta toJSON inválido", async () => {
    const { calls, service } = createService();
    await service.recordApiExchangeSafe({
      marketplace: Marketplace.MERCADO_LIVRE,
      requestName: "large",
      method: "POST",
      url: "https://api",
      requestBody: { large: "x".repeat(21_000) },
      responseBody: { toJSON: () => { throw new Error("cannot serialize"); } },
    });
    const data = calls[0].args[0] as any;
    assert.equal(data.requestBody.truncated, true);
    assert.equal(data.requestBody.preview.length, 20_000);
    assert.equal(data.responseBody, "[Unserializable]");
  });

  it("remove expirados em lotes e sinaliza limite", async () => {
    let webhookPage = 0;
    let apiPage = 0;
    const { service } = createService({
      findExpiredWebhookLogIds: () => ++webhookPage <= 2 ? ["w1", "w2"] : [],
      deleteWebhookLogsByIds: 2,
      findExpiredApiExchangeLogIds: () => ++apiPage === 1 ? ["a1"] : [],
      deleteApiExchangeLogsByIds: 1,
    });
    assert.deepEqual(await service.purgeExpiredLogs(2, 2), {
      webhookLogsDeleted: 4,
      apiExchangeLogsDeleted: 1,
      marketplaceAuditPurgeLimitReached: true,
    });

    const empty = createService();
    assert.deepEqual(await empty.service.purgeExpiredLogs(), {
      webhookLogsDeleted: 0,
      apiExchangeLogsDeleted: 0,
      marketplaceAuditPurgeLimitReached: false,
    });
  });
});

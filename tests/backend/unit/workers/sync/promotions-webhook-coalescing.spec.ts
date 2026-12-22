import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PromotionsWebhookService } from "@orbmetrics/workers/sync/services/promotions-webhook.service";

function buildService(options?: {
  cacheDisabled?: boolean;
  deadlineDate?: string | null;
  notificationCreated?: boolean;
  preferencesEnabled?: boolean;
  promotionMissing?: boolean;
  releaseFails?: boolean;
  syncFails?: boolean;
  userMissing?: boolean;
}) {
  const syncCalls: string[] = [];
  const releases: Array<{ key: string; token: string }> = [];
  const notifications: Array<Record<string, unknown>> = [];
  let lockAttempt = 0;
  const service = new PromotionsWebhookService(
    {
      findById: async () => ({ id: "account-1", userId: "user-1" }),
    } as never,
    {
      getCandidate: async () => ({
        promotion_id: "promotion-1",
        type: "DEAL",
        item_id: "MLB1",
      }),
      syncSinglePromotion: async () => {
        syncCalls.push("promotion-1");
        if (options?.syncFails) throw new Error("provider failed");
        if (options?.promotionMissing) return null;
        return {
          name: "Promoção",
          type: "DEAL",
          start_date: "2026-09-03T00:00:00.000Z",
          finish_date: "2026-09-04T00:00:00.000Z",
          deadline_date: options?.deadlineDate ?? null,
        };
      },
    } as never,
    {
      createOnce: async (...args: unknown[]) => {
        notifications.push({ args });
        return options?.notificationCreated ?? true;
      },
    } as never,
    {
      findById: async () =>
        options?.userMissing ? null : { timezone: "America/Sao_Paulo" },
    } as never,
    {
      findNotificationPreferencesByUserId: async () => ({
        promotionInviteNotificationsEnabled: options?.preferencesEnabled
          ? true
          : false,
      }),
    } as never,
    options?.cacheDisabled
      ? undefined
      : ({
          setIfAbsentRaw: async () => {
            lockAttempt += 1;
            return lockAttempt === 1;
          },
          deleteIfMatchesRaw: async (key: string, token: string) => {
            releases.push({ key, token });
            if (options?.releaseFails) throw new Error("redis failed");
            return true;
          },
        } as never),
  );
  return { service, syncCalls, releases, notifications };
}

describe("PromotionsWebhookService | coalescing", () => {
  it("sincroniza uma promoção uma única vez dentro da janela", async () => {
    const { service, syncCalls, releases } = buildService();

    await service.handleCandidate("account-1", "/candidates/first");
    await service.handleCandidate("account-1", "/candidates/second");

    assert.deepEqual(syncCalls, ["promotion-1"]);
    assert.equal(releases.length, 0);
  });

  it("libera a chave quando o processamento falha para preservar retry", async () => {
    const { service, releases } = buildService({ syncFails: true });

    await assert.rejects(
      service.handleCandidate("account-1", "/candidates/first"),
      /provider failed/,
    );

    assert.equal(releases.length, 1);
    assert.match(releases[0]?.key ?? "", /account-1:promotion-1$/);
    assert.ok(releases[0]?.token);
  });

  it("não mascara o erro original quando a liberação do lock falha", async () => {
    const { service } = buildService({ syncFails: true, releaseFails: true });

    await assert.rejects(
      service.handleCandidate("account-1", "/candidates/first"),
      /provider failed/,
    );
  });

  it("processa sem cache usando timezone padrão e sem prazo", async () => {
    const { service, notifications, releases } = buildService({
      cacheDisabled: true,
      preferencesEnabled: true,
      userMissing: true,
    });

    await service.handleCandidate("account-1", "/candidates/first");

    assert.equal(notifications.length, 1);
    assert.equal(releases.length, 0);
  });

  it("não notifica quando a sincronização não encontra a promoção", async () => {
    const { service, notifications } = buildService({
      preferencesEnabled: true,
      promotionMissing: true,
    });

    await service.handleCandidate("account-1", "/candidates/first");

    assert.equal(notifications.length, 0);
  });

  it("preserva dedupe de notificação para promoção com prazo", async () => {
    const { service, notifications } = buildService({
      deadlineDate: new Date(Date.now() + 2 * 60 * 60 * 1_000).toISOString(),
      notificationCreated: false,
      preferencesEnabled: true,
    });

    await service.handleCandidate("account-1", "/candidates/first");

    assert.equal(notifications.length, 1);
  });
});

import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PwaDisplayMode,
  WebPushDeliveryStatus,
  WebPushDispatchStatus,
  WebPushSubscriptionStatus,
} from "@prisma/client";
import { WebPushService } from "@orbmetrics/core/web-push/web-push.service";
import { WebPushRepository } from "@orbmetrics/core/web-push/web-push.repository";
import { buildWebPushPayload, normalizeWebPushActionUrl } from "@orbmetrics/core/web-push/web-push-payload";

const installationId = "12345678-1234-1234-1234-123456789abc";
const subscriptionInput = {
  installationId,
  displayMode: PwaDisplayMode.STANDALONE,
  platform: "ios",
  pushPermission: "granted",
  endpoint: "https://fcm.googleapis.com/push/abc",
  expirationTime: null,
  keys: { p256dh: "p".repeat(32), auth: "a".repeat(8) },
} as any;

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

describe("WebPushService e payload", () => {
  it("habilita configuração somente com flag e chaves completas", () => {
    const previous = { enabled: process.env.WEB_PUSH_ENABLED, key: process.env.WEB_PUSH_VAPID_PUBLIC_KEY, id: process.env.WEB_PUSH_VAPID_KEY_ID };
    const service = new WebPushService({} as never);
    try {
      delete process.env.WEB_PUSH_ENABLED;
      assert.deepEqual(service.getPublicConfig(), { enabled: false, publicKey: null, keyId: null });
      process.env.WEB_PUSH_ENABLED = "true";
      process.env.WEB_PUSH_VAPID_PUBLIC_KEY = "public";
      process.env.WEB_PUSH_VAPID_KEY_ID = "key-1";
      assert.deepEqual(service.getPublicConfig(), { enabled: true, publicKey: "public", keyId: "key-1" });
    } finally {
      for (const [key, value] of [["WEB_PUSH_ENABLED", previous.enabled], ["WEB_PUSH_VAPID_PUBLIC_KEY", previous.key], ["WEB_PUSH_VAPID_KEY_ID", previous.id]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

  it("registra, assina, consulta e remove instalação sem expor IDs crus", async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const repository = new Proxy({
      upsertInstallation: () => undefined, upsertSubscription: () => undefined,
      revokeInstallationSubscription: () => 1,
      getStatus: () => ({ installation: { displayMode: PwaDisplayMode.STANDALONE, platform: "ios", pushPermission: "granted", lastSeenAt: new Date("2026-08-21") }, activeSubscriptions: 1 }),
    } as Record<string, (...args: any[]) => unknown>, {
      get(source, property: string) { return (...args: unknown[]) => { calls.push({ method: property, args }); return Promise.resolve(source[property](...args)); }; },
    });
    const service = new WebPushService(repository as never);
    const previous = { enabled: process.env.WEB_PUSH_ENABLED, key: process.env.WEB_PUSH_VAPID_PUBLIC_KEY, id: process.env.WEB_PUSH_VAPID_KEY_ID };
    process.env.WEB_PUSH_ENABLED = "true"; process.env.WEB_PUSH_VAPID_PUBLIC_KEY = "public"; process.env.WEB_PUSH_VAPID_KEY_ID = "key-1";
    try {
      const installation = await service.recordInstallation("user-1", subscriptionInput);
      assert.equal(installation.activeSubscription, true);
      await service.subscribe("user-1", subscriptionInput);
      await service.unsubscribe("user-1", installationId);
      assert.match(String(calls[0]?.args[1]), /^[a-f0-9]{64}$/);
      assert.notEqual(calls[0]?.args[1], installationId);
      assert.match(String(calls.find((call) => call.method === "upsertSubscription")?.args[2]), /^[a-f0-9]{64}$/);
    } finally {
      for (const [key, value] of [["WEB_PUSH_ENABLED", previous.enabled], ["WEB_PUSH_VAPID_PUBLIC_KEY", previous.key], ["WEB_PUSH_VAPID_KEY_ID", previous.id]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

  it("valida feature, instalação, endpoint e chaves", async () => {
    const service = new WebPushService({} as never);
    await assert.rejects(service.subscribe("u", subscriptionInput), (error) => statusOf(error) === 400);
    for (const bad of ["short", "x".repeat(129), "not-a-uuid"]) {
      await assert.rejects(service.recordInstallation("u", { ...subscriptionInput, installationId: bad }), (error) => statusOf(error) === 400);
    }
    const previous = { enabled: process.env.WEB_PUSH_ENABLED, key: process.env.WEB_PUSH_VAPID_PUBLIC_KEY, id: process.env.WEB_PUSH_VAPID_KEY_ID };
    process.env.WEB_PUSH_ENABLED = "true"; process.env.WEB_PUSH_VAPID_PUBLIC_KEY = "public"; process.env.WEB_PUSH_VAPID_KEY_ID = "key";
    try {
      for (const endpoint of ["invalid", "http://fcm.googleapis.com/x", "https://user:pass@fcm.googleapis.com/x", "https://evil.example/x", "https://fakefcm.googleapis.com/x"]) {
        await assert.rejects(service.subscribe("u", { ...subscriptionInput, endpoint }), (error) => statusOf(error) === 400);
      }
      for (const keys of [{ p256dh: "p", auth: "a".repeat(8) }, { p256dh: "p".repeat(513), auth: "a".repeat(8) }, { p256dh: "p".repeat(32), auth: "a" }, { p256dh: "p".repeat(32), auth: "a".repeat(257) }]) {
        await assert.rejects(service.subscribe("u", { ...subscriptionInput, keys }), (error) => statusOf(error) === 400);
      }
    } finally {
      for (const [key, value] of [["WEB_PUSH_ENABLED", previous.enabled], ["WEB_PUSH_VAPID_PUBLIC_KEY", previous.key], ["WEB_PUSH_VAPID_KEY_ID", previous.id]] as const) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
    }
  });

  it("normaliza rotas internas e usa conteúdo seguro para suporte", () => {
    assert.equal(normalizeWebPushActionUrl(undefined), "/dashboard");
    assert.equal(normalizeWebPushActionUrl("https://evil.example"), "/dashboard");
    assert.equal(normalizeWebPushActionUrl("//evil.example"), "/dashboard");
    assert.equal(normalizeWebPushActionUrl(" /dashboard/vendas?q=1#x "), "/dashboard/vendas?q=1#x");
    const base = { id: "n1", title: "T".repeat(100), body: "B".repeat(300), data: null } as any;
    assert.equal(buildWebPushPayload({ ...base, type: "MARKETPLACE_DISCONNECTED" }).notification.navigate, "/dashboard/marketplaces");
    assert.equal(buildWebPushPayload({ ...base, type: "MARKETPLACE_ACTION_REQUIRED" }).notification.navigate, "/dashboard/marketplaces");
    const reply = buildWebPushPayload({ ...base, type: "SUPPORT_TICKET_REPLY" });
    assert.equal(reply.notification.title, "Nova resposta do suporte");
    assert.equal(reply.notification.navigate, "/dashboard/suporte");
    const resolved = buildWebPushPayload({ ...base, type: "SUPPORT_TICKET_RESOLVED" });
    assert.equal(resolved.notification.title, "Atualização no seu ticket");
    const generic = buildWebPushPayload({ ...base, type: "OTHER", data: { actionUrl: "/custom" } });
    assert.equal(generic.notification.title.length, 80);
    assert.equal(generic.notification.body.length, 240);
    assert.equal(generic.notification.navigate, "/custom");
  });
});

describe("WebPushRepository", () => {
  it("transfere instalação revogando subscriptions do antigo usuário", async () => {
    const updates: any[] = [];
    const tx = {
      pwaInstallation: { findUnique: async () => ({ id: "install-1", userId: "old" }), upsert: async ({ create }: any) => ({ id: "install-1", ...create }) },
      webPushSubscription: { updateMany: async (args: any) => updates.push(args) },
    };
    const repository = new WebPushRepository({ $transaction: async (fn: any) => fn(tx) } as never);
    const result = await repository.upsertInstallation("new", "hash", subscriptionInput);
    assert.equal(result.userId, "new");
    assert.equal(updates[0].data.status, WebPushSubscriptionStatus.REVOKED);
  });

  it("substitui subscription ativa e trata endpoint transferido", async () => {
    const actions: string[] = [];
    const tx = {
      pwaInstallation: { findFirstOrThrow: async () => ({ id: "install-1" }), update: async () => actions.push("touch") },
      webPushSubscription: {
        findUnique: async () => ({ id: "old", userId: "other" }),
        upsert: async ({ create }: any) => ({ id: "sub-1", endpointHash: "endpoint-hash", ...create }),
        updateMany: async () => actions.push("revoke-old"),
      },
    };
    const repository = new WebPushRepository({ $transaction: async (fn: any) => fn(tx) } as never);
    const result = await repository.upsertSubscription("user-1", "install-hash", "endpoint-hash", { ...subscriptionInput, expirationTime: Date.now() + 1000 }, "key-1");
    assert.equal(result.id, "sub-1");
    assert.deepEqual(actions, ["revoke-old", "touch"]);
  });

  it("revoga por instalação e calcula status com ou sem instalação", async () => {
    let installation: any = { id: "install-1" };
    const repository = new WebPushRepository({
      pwaInstallation: { findFirst: async () => installation },
      webPushSubscription: { updateMany: async () => ({ count: 2 }), count: async () => 1 },
    } as never);
    assert.equal(await repository.revokeInstallationSubscription("user-1", "hash"), 2);
    assert.equal((await repository.getStatus("user-1")).activeSubscriptions, 1);
    installation = null;
    assert.equal(await repository.revokeInstallationSubscription("user-1", "missing"), 0);
    assert.deepEqual(await repository.getStatus("user-1", "missing"), { installation: null, activeSubscriptions: 0 });
  });

  it("lista usuários administrativos com combinações de filtros", async () => {
    const queries: any[] = [];
    const rows = [{
      id: "u1", name: "User", email: "u@example.com", memberOf: null,
      pwaInstallations: [{ displayMode: PwaDisplayMode.STANDALONE, platform: "ios", pushPermission: "granted", lastSeenAt: new Date("2026-08-20") }],
      webPushSubscriptions: [{ id: "sub-1" }],
    }];
    const prisma = {
      user: {
        findMany: (args: any) => { queries.push(args); return Promise.resolve(rows); },
        count: (args: any) => { queries.push(args); return Promise.resolve(1); },
      },
      $transaction: async (promises: Promise<unknown>[]) => Promise.all(promises),
    };
    const repository = new WebPushRepository(prisma as never);
    for (const input of [
      { search: "user", pushEligible: true, pwaDetected: true, page: 1, pageSize: 20 },
      { pushEligible: false, pwaDetected: false, page: 1, pageSize: 20 },
      { page: 1, pageSize: 20 },
    ]) {
      const result = await repository.listAdminUsers(input);
      assert.equal(result.users[0]?.pwaDetected, true);
      assert.equal(result.users[0]?.pushEligible, true);
      assert.deepEqual(result.summary, { pwaDetected: 1, pushEligible: 1 });
    }
    assert.equal(queries.length, 12);
  });

  it("delega eligibility, delivery e lifecycle de dispatch", async () => {
    const updates: Array<{ model: string; args: any }> = [];
    const model = (name: string) => ({
      findMany: async () => name === "user" ? [{ id: "u1" }] : name === "dispatch" ? [{ id: "d1" }] : [{ id: "row-1" }],
      count: async () => 1,
      findUnique: async () => ({ id: "d1" }),
      updateMany: async (args: any) => { updates.push({ model: name, args }); return { count: 1 }; },
      update: async (args: any) => { updates.push({ model: name, args }); return args.data; },
      upsert: async (args: any) => { updates.push({ model: name, args }); return { id: "delivery-1" }; },
      deleteMany: async () => ({ count: 1 }),
    });
    const repository = new WebPushRepository({
      user: model("user"), webPushSubscription: model("subscription"), webPushDispatch: model("dispatch"),
      webPushDelivery: model("delivery"), pwaInstallation: model("installation"),
    } as never);
    assert.deepEqual(await repository.findExistingUserIds(["u1"]), ["u1"]);
    assert.equal(await repository.countPushEligibleUsers(["u1"]), 1);
    assert.equal(await repository.hasActiveSubscription("u1"), true);
    assert.equal((await repository.findDispatchById("d1"))?.id, "d1");
    assert.equal(await repository.claimDispatch("d1", new Date()), true);
    assert.equal((await repository.findActiveSubscriptions("u1")).length, 1);
    await repository.ensureDelivery("d1", { id: "s1", endpointHash: "hash" } as any);
    await repository.markDeliverySent("delivery", 201);
    await repository.markDeliveryGone("delivery", 410);
    await repository.markDeliveryFailed("delivery", "x".repeat(100), 500);
    await repository.revokeSubscription("s1", false);
    await repository.revokeSubscription("s2", true);
    await repository.completeDispatch("d1", false);
    await repository.completeDispatch("d2", true);
    await repository.rescheduleDispatch("d1", "x".repeat(100), new Date());
    await repository.failDispatch("d1", "x".repeat(100));
    assert.deepEqual(await repository.findRecoverableDispatchIds(new Date(), new Date(), 10), ["d1"]);
    assert.equal(updates.some((row) => row.args.data?.status === WebPushDeliveryStatus.SENT), true);
    assert.equal(updates.some((row) => row.args.data?.status === WebPushDispatchStatus.SKIPPED), true);
    assert.equal(updates.some((row) => row.args.data?.status === WebPushSubscriptionStatus.EXPIRED), true);
  });

  it("purga dispatches, subscriptions e instalações com retorno vazio", async () => {
    const make = (rows: any[]) => ({ findMany: async () => rows, deleteMany: async () => ({ count: rows.length }) });
    const full = new WebPushRepository({ webPushDispatch: make([{ id: "d" }]), webPushSubscription: make([{ id: "s" }]), pwaInstallation: make([{ id: "i" }]) } as never);
    assert.equal(await full.purgeExpired(new Date(), 10), 1);
    assert.equal(await full.purgeInactiveSubscriptions(new Date(), 10), 1);
    assert.equal(await full.purgeStaleInstallations(new Date(), 10), 1);
    const empty = new WebPushRepository({ webPushDispatch: make([]), webPushSubscription: make([]), pwaInstallation: make([]) } as never);
    assert.equal(await empty.purgeExpired(new Date(), 10), 0);
    assert.equal(await empty.purgeInactiveSubscriptions(new Date(), 10), 0);
    assert.equal(await empty.purgeStaleInstallations(new Date(), 10), 0);
  });
});

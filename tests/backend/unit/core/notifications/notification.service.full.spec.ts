import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import axios from "axios";
import { NotificationService } from "@orbmetrics/core/notifications/notification.service";

const originalWebPush = process.env.WEB_PUSH_ENABLED;
const originalDiscord = process.env.DISCORD_WEBHOOK_WORKERS;
const originalAxiosPost = axios.post;

afterEach(() => {
  if (originalWebPush === undefined) delete process.env.WEB_PUSH_ENABLED;
  else process.env.WEB_PUSH_ENABLED = originalWebPush;
  if (originalDiscord === undefined) delete process.env.DISCORD_WEBHOOK_WORKERS;
  else process.env.DISCORD_WEBHOOK_WORKERS = originalDiscord;
  axios.post = originalAxiosPost;
});

function createHarness(options: {
  createOnce?: unknown;
  create?: unknown;
  publishError?: Error;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const notification = {
    id: "notification-1",
    userId: "user-1",
    type: "SALE_CONFIRMED",
    title: "Venda",
    body: "Nova venda",
  };
  const repository = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ target: "repository", method, args });
      if (method === "create") return options.create ?? { notification, webPushDispatchId: "dispatch-1" };
      if (method === "createOnce") return options.createOnce === undefined
        ? { notification, webPushDispatchId: "dispatch-1" }
        : options.createOnce;
      if (method === "existsByDedupe") return true;
      if (method === "findByUserId") return [notification];
      if (method === "markAsRead") return { ...notification, read: true };
      if (method === "countUnread") return 1;
      if (method === "purgeExpiredHidden") return 2;
      return undefined;
    },
  });
  const cache = {
    publish: async (...args: unknown[]) => {
      calls.push({ target: "cache", method: "publish", args });
      if (options.publishError) throw options.publishError;
    },
  };
  const previousFrontendUrl = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = "http://localhost:3000";
  const service = new NotificationService(repository as never, cache as never);
  if (previousFrontendUrl === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = previousFrontendUrl;
  return { calls, notification, service };
}

describe("NotificationService | persistência e entrega", () => {
  it("cria notificação, emite SSE e publica outbox Web Push", async () => {
    process.env.WEB_PUSH_ENABLED = "true";
    const { calls, notification, service } = createHarness();
    const events: unknown[] = [];
    const subscription = service.createStream("user-1").subscribe((event) => events.push(event.data));
    await service.create("user-1", "SALE_CONFIRMED", "Venda", "Nova venda", { orderId: "order-1" });
    subscription.unsubscribe();
    assert.deepEqual(events, [notification]);
    const input = calls.find((call) => call.target === "repository" && call.method === "create")!.args[0] as any;
    assert.equal(input.inAppVisible, true);
    assert.equal(input.webPushDispatchExpiresAt instanceof Date, true);
    assert.equal(calls.filter((call) => call.target === "cache").length, 2);
  });

  it("respeita dedupe e retenção de push-only", async () => {
    const duplicate = createHarness({ createOnce: null });
    assert.equal(await duplicate.service.createOnce("user-1", "SUPPORT_TICKET_REPLY", "T", "B", "key"), false);
    assert.equal(await duplicate.service.createPushOnlyOnce("user-1", "SALES_DIGEST_MORNING", "T", "B", "key"), false);
    assert.equal(duplicate.calls.some((call) => call.target === "cache"), false);

    process.env.WEB_PUSH_ENABLED = "true";
    const created = createHarness();
    assert.equal(await created.service.createOnce("user-1", "SUPPORT_TICKET_REPLY", "T", "B", "key"), true);
    assert.equal(await created.service.createPushOnlyOnce("user-1", "SALES_DIGEST_MORNING", "T", "B", "key"), true);
    const pushOnly = created.calls.filter((call) => call.method === "createOnce")[1].args[0] as any;
    assert.equal(pushOnly.inAppVisible, false);
    assert.equal(pushOnly.expiresAt instanceof Date, true);
  });

  it("delega consultas e mutações de leitura", async () => {
    const { service } = createHarness();
    assert.equal(await service.existsByDedupe("user-1", "SALE_CONFIRMED", "key"), true);
    assert.equal((await service.getByUserId("user-1", 5)).length, 1);
    assert.equal((await service.markAsRead("notification-1", "user-1") as any).read, true);
    await service.markAllAsRead("user-1");
    assert.equal(await service.countUnread("user-1"), 1);
    assert.equal(await service.purgeExpiredHidden(new Date(), 10), 2);
  });

  it("preserva operação quando Redis falha e ignora dispatch ausente", async () => {
    const { calls, service } = createHarness({
      create: { notification: { id: "n", userId: "user-1" }, webPushDispatchId: null },
      publishError: new Error("redis unavailable"),
    });
    await service.create("user-1", "SALE_CONFIRMED", "T", "B");
    assert.equal(calls.filter((call) => call.target === "cache").length, 1);

    const withDispatch = createHarness({ publishError: new Error("redis unavailable") });
    await withDispatch.service.create("user-1", "SALE_CONFIRMED", "T", "B");
    assert.equal(withDispatch.calls.filter((call) => call.target === "cache").length, 2);
  });

  it("aceita pub/sub remoto, ignora eco e payload inválido", () => {
    const { notification, service } = createHarness();
    const events: unknown[] = [];
    const subscription = service.createStream("user-1").subscribe((event) => events.push(event.data));
    const instanceId = (service as any).instanceId;
    (service as any).handlePubSubMessage(JSON.stringify({ originInstanceId: "remote", notification }));
    (service as any).handlePubSubMessage(JSON.stringify({ originInstanceId: instanceId, notification }));
    (service as any).handlePubSubMessage(JSON.stringify({ originInstanceId: "remote", notification: {} }));
    (service as any).handlePubSubMessage("invalid json");
    subscription.unsubscribe();
    assert.deepEqual(events, [notification]);
  });

  it("fecha subscriber no destroy", async () => {
    const { service } = createHarness();
    let quit = false;
    (service as any).subscriber = { quit: async () => { quit = true; } };
    await service.onModuleDestroy();
    assert.equal(quit, true);
    (service as any).subscriber = undefined;
    await service.onModuleDestroy();
  });

  it("emite heartbeat do SSE e limpa o intervalo ao desconectar", () => {
    const { service } = createHarness();
    const originalSetInterval = global.setInterval;
    const originalClearInterval = global.clearInterval;
    let cleared = false;
    try {
      (global as any).setInterval = (callback: () => void) => {
        callback();
        return "timer-1";
      };
      (global as any).clearInterval = (timer: unknown) => {
        assert.equal(timer, "timer-1");
        cleared = true;
      };
      const events: unknown[] = [];
      const subscription = service.createStream("user-1").subscribe((event) => events.push(event.data));
      subscription.unsubscribe();
      assert.deepEqual(events, [""]);
      assert.equal(cleared, true);
    } finally {
      global.setInterval = originalSetInterval;
      global.clearInterval = originalClearInterval;
    }
  });

  it("envia e-mails não locais com políticas estrita e sensível", async () => {
    const { service } = createHarness();
    (service as any).isLocalRuntime = false;
    await service.sendEmail("to@example.com", "subject", "<p>body</p>");
    await assert.rejects(service.sendEmailStrict("to@example.com", "subject", "body"), /Resend indisponível/);
    await assert.rejects(service.sendSensitiveEmailStrict("to@example.com", "subject", "body"), /sensível indisponível/);

    const sent: Array<{ args: unknown[] }> = [];
    (service as any).resend = { emails: { send: async (...args: unknown[]) => {
      sent.push({ args });
      return { error: null };
    } } };
    await service.sendEmail("to@example.com", "subject", "body", "suporte", "contato");
    await service.sendEmailStrict("to@example.com", "subject", "body", "noreply", undefined, "idem-1");
    await service.sendSensitiveEmailStrict("to@example.com", "subject", "body", "contato", "suporte");
    assert.equal(sent.length, 3);
    assert.deepEqual(sent[1].args[1], { idempotencyKey: "idem-1" });

    (service as any).resend = { emails: { send: async () => ({ error: { message: "provider failed" } }) } };
    await service.sendEmail("to@example.com", "subject", "body");
    await assert.rejects(service.sendEmailStrict("to@example.com", "subject", "body"), /provider failed/);
    await assert.rejects(service.sendSensitiveEmailStrict("to@example.com", "subject", "body"), /e-mail sensível/);
    (service as any).resend = { emails: { send: async () => { throw new Error("PII provider body"); } } };
    await assert.rejects(service.sendSensitiveEmailStrict("to@example.com", "subject", "body"), /e-mail sensível/);
  });

  it("formata alertas Discord e absorve falha de rede", async () => {
    const { service } = createHarness();
    await service.sendDiscordAlert({ channel: "workers", level: "info", title: "Sem webhook" });

    process.env.DISCORD_WEBHOOK_WORKERS = "https://discord.example/webhook";
    const payloads: unknown[] = [];
    axios.post = (async (_url: string, payload: unknown) => {
      payloads.push(payload);
      return { data: {} };
    }) as never;
    await service.sendDiscordAlert({
      channel: "workers", level: "warning", title: "Fila", description: "linha 1\nlinha 2",
      fields: [{ name: "Conta", value: "account-1", inline: true }],
    });
    const embed = (payloads[0] as any).embeds[0];
    assert.equal(embed.description, "> linha 1\n> linha 2");
    assert.equal(embed.fields.length, 2);

    axios.post = (async () => {
      const error = new axios.AxiosError("discord down");
      (error as any).response = { status: 503 };
      throw error;
    }) as never;
    await service.sendDiscordAlert({ channel: "workers", level: "critical", title: "Falha" });
  });

  it("extrai links seguros e limita preview local", () => {
    const { service } = createHarness();
    const links = (service as any).extractEmailLinks(`
      <a href="https://one.example">one</a><a href='https://one.example'>duplicate</a>
      <a href=https://two.example>two</a><a href="mailto:x@y.com">mail</a>
      <a href="tel:123">tel</a><a href="javascript:alert(1)">bad</a>
    `);
    assert.deepEqual(links, ["https://one.example", "https://two.example"]);
    const preview = (service as any).buildEmailPreview(`<style>hidden</style><script>bad</script><p>${"x".repeat(2_100)}</p>`);
    assert.equal(preview.endsWith("chars no total)"), true);
    assert.equal((service as any).buildEmailPreview("<p>short</p>"), "short");
  });

  it("suprime e-mails comuns em localhost e resolve todos os canais Discord", async () => {
    const { service } = createHarness();
    await service.sendEmail("to@example.com", "subject", '<a href="https://example.com">body</a>');
    await service.sendEmailStrict("to@example.com", "subject", "<p>body</p>", "contato", "suporte");
    const previous = {
      users: process.env.DISCORD_WEBHOOK_USERS,
      suporte: process.env.DISCORD_WEBHOOK_SUPORTE,
      logs: process.env.DISCORD_WEBHOOK_LOGS,
      critical: process.env.DISCORD_WEBHOOK_CRITICAL,
    };
    try {
      process.env.DISCORD_WEBHOOK_USERS = "users";
      process.env.DISCORD_WEBHOOK_SUPORTE = "support";
      process.env.DISCORD_WEBHOOK_LOGS = "logs";
      process.env.DISCORD_WEBHOOK_CRITICAL = "critical";
      assert.deepEqual(
        ["users", "suporte", "logs", "critical", "unknown"].map((channel) =>
          (service as any).getDiscordWebhookUrl(channel)),
        ["users", "support", "logs", "critical", undefined],
      );
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        const envKey = `DISCORD_WEBHOOK_${key.toUpperCase()}`;
        if (value === undefined) delete process.env[envKey];
        else process.env[envKey] = value;
      }
    }
  });
});

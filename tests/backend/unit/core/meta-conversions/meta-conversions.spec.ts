import * as assert from "node:assert/strict";
import { beforeEach, afterEach, describe, it } from "node:test";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import {
  MetaConversionsRepository, persistMetaRegistration, persistMetaConnection, persistMetaPurchase,
} from "@orbmetrics/core/meta-conversions/meta-conversions.repository";
import { MetaConversionsService } from "@orbmetrics/core/meta-conversions/meta-conversions.service";
import { MetaConversionsGateway, MetaDeliveryError } from "@orbmetrics/core/meta-conversions/meta-conversions.gateway";
import { metaAmount, META_CONVERSIONS_ENABLED } from "@orbmetrics/core/meta-conversions/meta-conversions.types";

const original = { ...process.env };
const user = { id: "u1", email: " USER@EXAMPLE.COM ", phoneNumber: "(11) 99999-0000" };
const consent = () => ({ id: "c1", userId: null as string | null, marketing: true, expiresAt: new Date(Date.now() + 60_000), policyVersion: "2026-05-11", bannerVersion: "1" });
const context = { metaSubjectId: "subject-1234567890", metaFbp: "fb.1.1793400000000.123", metaFbc: "fb.1.1793400000000.click" };

function fixture() {
  let preference: ReturnType<typeof consent> | null = consent();
  let attribution: { consentPreferenceId: string; fbp: string | null; fbc: string | null; consent: ReturnType<typeof consent> } | null = null;
  let attributionReads = 0;
  let preferenceInserts = 0;
  let identityBatches = 0;
  let eventBatches = 0;
  const consentEvents: Record<string, unknown>[] = [];
  const events: Record<string, unknown>[] = [];
  const identities = new Set<string>();
  const tx = {
    cookieConsentPreference: {
      createManyAndReturn: async () => {
        preferenceInserts++;
        if (preference) return [];
        preference = consent();
        return [preference];
      },
      findUnique: async () => preference,
    },
    cookieConsentEvent: { create: async ({ data }: { data: Record<string, unknown> }) => { consentEvents.push(data); } },
    metaAttribution: {
      upsert: async ({ create }: { create: { consentPreferenceId: string; fbp: string | null; fbc: string | null } }) => {
        if (!preference) throw new Error("consentimento ausente no mock");
        attribution ??= { ...create, consent: preference };
        return attribution;
      },
      findUnique: async () => { attributionReads++; return attribution; },
    },
    user: { findUniqueOrThrow: async () => user },
    metaConversionIdentity: { createManyAndReturn: async ({ data }: { data: { id: string }[] }) => {
      identityBatches++;
      return data.filter(item => {
        if (identities.has(item.id)) return false;
        identities.add(item.id);
        return true;
      }).map(item => ({ id: item.id }));
    } },
    metaConversionEvent: { createMany: async ({ data }: { data: Record<string, unknown>[] }) => { eventBatches++; events.push(...data); } },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, events, identities, consentEvents,
    getAttributionReads: () => attributionReads,
    getBatches: () => ({ preferenceInserts, identityBatches, eventBatches }),
    setPreference: (p: ReturnType<typeof consent> | null) => { preference = p; if (attribution && p) attribution.consent = p; },
    setAttribution: (value: null) => { attribution = value; },
    setAttributionConsentId: (id: string) => { if (attribution) attribution.consentPreferenceId = id; },
    setAttributionConsent: (value: ReturnType<typeof consent>) => { if (attribution) attribution.consent = value; },
  };
}

beforeEach(() => {
  process.env.META_CONVERSIONS_ENABLED = "true";
  process.env.META_PIXEL_ID = "1142458787308695";
  process.env.META_PIXEL_ENABLED = "true";
  process.env.PRIVACY_AUDIT_SECRET = "test-secret";
  delete process.env.COOKIE_CONSENT_POLICY_VERSION;
  delete process.env.COOKIE_CONSENT_BANNER_VERSION;
});
afterEach(() => { process.env = { ...original }; });

describe("Meta intents", () => {
  it("confirma cadastro/trial com hash, cookies e identidade permanente", async () => {
    const f = fixture();
    await persistMetaRegistration(f.tx, user, context);
    await persistMetaRegistration(f.tx, user, context);
    assert.equal(f.getAttributionReads(), 0, "o cadastro reaproveita a atribuição gravada na mesma transação");
    assert.deepEqual(f.getBatches(), { preferenceInserts: 2, identityBatches: 2, eventBatches: 1 });
    assert.equal(f.events.length, 2);
    const payload = f.events[0].payload as { user_data: Record<string, unknown>; custom_data: Record<string, unknown>; event_id: string; event_name: string; event_source_url: string };
    assert.deepEqual(payload.user_data, { external_id: [createHash("sha256").update("u1").digest("hex")], em: [createHash("sha256").update("user@example.com").digest("hex")], ph: [createHash("sha256").update("5511999990000").digest("hex")], fbp: context.metaFbp, fbc: context.metaFbc });
    assert.equal(payload.event_name, "CompleteRegistration");
    assert.equal(payload.event_id, "reg_u1");
    assert.deepEqual(payload.custom_data, { content_name: "cadastro" });
    assert.equal(new URL(payload.event_source_url).search, "");
    assert.deepEqual((f.events[1].payload as { custom_data: unknown }).custom_data, { value: 0, currency: "BRL", predicted_ltv: 97.9 });
    f.events.length = 0;
    await persistMetaRegistration(f.tx, user, context);
    assert.equal(f.events.length, 0, "expurgo não perde a identidade");
  });

  it("envia contexto somente nos eventos de cadastro com consentimento", async () => {
    const f = fixture(); const registrationRequest = { clientIpAddress: "8.8.8.8", clientUserAgent: "Synthetic browser/1" };
    await persistMetaRegistration(f.tx, user, { ...context, registrationRequest });
    for (const event of f.events) {
      const data = (event.payload as {user_data: Record<string, unknown>}).user_data;
      assert.equal(data.client_ip_address, registrationRequest.clientIpAddress); assert.equal(data.client_user_agent, registrationRequest.clientUserAgent);
      assert.deepEqual(data.external_id, [createHash("sha256").update(user.id).digest("hex")]);
      assert.equal(data.fbp, context.metaFbp); assert.equal(data.fbc, context.metaFbc);
      assert.deepEqual(data.ph, [createHash("sha256").update("5511999990000").digest("hex")]);
    }
    await persistMetaConnection(f.tx, user.id, "SHOPEE");
    const connection = (f.events[2].payload as {user_data: Record<string, unknown>}).user_data;
    assert.equal(connection.client_ip_address, undefined); assert.equal(connection.client_user_agent, undefined);
    await persistMetaPurchase(f.tx, user.id, { orderId: "synthetic-order", amount: 97.9, paidAt: new Date(), plan: "PRO" });
    const purchase = (f.events[3].payload as { user_data: Record<string, unknown> }).user_data;
    assert.equal(purchase.client_ip_address, undefined); assert.equal(purchase.client_user_agent, undefined);
    await persistMetaRegistration(f.tx, user, { ...context, registrationRequest }); assert.equal(f.events.length, 4);
    const denied = fixture(); denied.setPreference({...consent(), marketing:false});
    await persistMetaRegistration(denied.tx, user, { ...context, registrationRequest }); assert.equal(denied.events.length, 0);
  });

  it("preserva caixa do identificador Orb ao calcular external_id", async () => {
    const f = fixture();
    await persistMetaRegistration(f.tx, { ...user, id: "UserCaseSensitive" }, context);
    const payload = f.events[0].payload as { user_data: { external_id: string[] } };
    assert.deepEqual(payload.user_data.external_id, [createHash("sha256").update("UserCaseSensitive").digest("hex")]);
  });

  it("cria o padrão uma vez e grava os dois eventos em lote", async () => {
    const f = fixture();
    f.setPreference(null);
    await persistMetaRegistration(f.tx, user, context);
    assert.equal(f.consentEvents.length, 1);
    assert.equal(f.consentEvents[0].action, "AUTO_DEFAULT");
    assert.deepEqual(f.getBatches(), { preferenceInserts: 1, identityBatches: 1, eventBatches: 1 });
    await persistMetaRegistration(f.tx, user, context);
    assert.equal(f.consentEvents.length, 1);
    assert.equal(f.events.length, 2);
  });

  it("não recria evento expurgado quando só uma das identidades já existe", async () => {
    const f = fixture();
    f.identities.add("reg_u1");
    await persistMetaRegistration(f.tx, user, context);
    assert.deepEqual(f.events.map(event => event.id), ["trial_u1"]);
  });

  it("não associa eventos a uma atribuição de outro consentimento", async () => {
    const f = fixture();
    await persistMetaRegistration(f.tx, user, context);
    f.events.length = 0;
    f.setAttributionConsentId("outro-consentimento");
    f.setAttributionConsent({ ...consent(), marketing: false });
    await persistMetaRegistration(f.tx, user, context);
    assert.equal(f.getAttributionReads(), 1);
    assert.equal(f.events.length, 0);
  });

  it("não cria atribuição ou eventos se a preferência concorrente não puder ser relida", async () => {
    const f = fixture();
    const tx = {
      ...f.tx,
      cookieConsentPreference: {
        createManyAndReturn: async () => [],
        findUnique: async () => null,
      },
      metaAttribution: {
        upsert: async () => { throw new Error("não deve criar atribuição"); },
      },
    };
    await persistMetaRegistration(tx as never, user, context);
    assert.deepEqual(f.consentEvents, []);
    assert.deepEqual(f.events, []);
    assert.equal(f.identities.size, 0);
  });

  it("não cria conversões se a atribuição anterior não puder ser relida", async () => {
    const f = fixture();
    let reads = 0;
    const tx = {
      ...f.tx,
      metaAttribution: {
        upsert: async () => ({ consentPreferenceId: "outra-preferencia" }),
        findUnique: async () => { reads++; return null; },
      },
    };
    await persistMetaRegistration(tx as never, user, context);
    assert.equal(reads, 1);
    assert.deepEqual(f.consentEvents, []);
    assert.deepEqual(f.events, []);
    assert.equal(f.identities.size, 0);
  });

  it("recusa consentimento negado, expirado, desatualizado e de outro usuário", async () => {
    for (const changes of [{ marketing: false }, { expiresAt: new Date(0) }, { policyVersion: "old" }, { bannerVersion: "old" }, { userId: "another" }]) {
      const f = fixture(); f.setPreference({ ...consent(), ...changes });
      await persistMetaRegistration(f.tx, user, context);
      assert.equal(f.events.length, 0);
    }
    const f = fixture();
    await persistMetaRegistration(f.tx, user);
    delete process.env.PRIVACY_AUDIT_SECRET; delete process.env.JWT_SECRET;
    await persistMetaRegistration(f.tx, user, context);
    assert.equal(f.events.length, 0);
  });

  it("permite identificadores ausentes e rejeita cookies inválidos sem inventar valores", async () => {
    const f = fixture();
    await persistMetaRegistration(f.tx, { ...user, phoneNumber: null }, { metaSubjectId: context.metaSubjectId, metaFbp: "bad" });
    assert.deepEqual(Object.keys((f.events[0].payload as { user_data: object }).user_data), ["external_id", "em"]);
    const international = fixture();
    await persistMetaRegistration(international.tx, { ...user, phoneNumber: "+1 202 555 0111" }, context);
    assert.ok((international.events[0].payload as { user_data: { ph: string[] } }).user_data.ph);
  });

  it("só gera conexão principal uma vez por marketplace e nunca sem atribuição", async () => {
    const f = fixture();
    await persistMetaConnection(f.tx, user.id, "SHOPEE");
    assert.equal(f.events.length, 0);
    await persistMetaRegistration(f.tx, user, context);
    for (const marketplace of ["MERCADO_LIVRE", "SHOPEE", "SHOPEE", "OTHER"]) await persistMetaConnection(f.tx, user.id, marketplace);
    assert.deepEqual(f.events.slice(2).map(event => event.id), ["conn_u1_mercadolivre", "conn_u1_shopee"]);
    f.setPreference({ ...consent(), marketing: false });
    f.setAttribution(null);
    await persistMetaConnection(f.tx, user.id, "SHOPEE");
    assert.equal(f.events.length, 4);
  });

  it("deduplica cobranças, congela valor real e preserva paidAt", async () => {
    const f = fixture(); await persistMetaRegistration(f.tx, user, context);
    const paidAt = new Date();
    const purchase = { orderId: "order1", paidAt, amount: 82.9, plan: "PRO" };
    await persistMetaPurchase(f.tx, user.id, purchase);
    await persistMetaPurchase(f.tx, user.id, purchase);
    await persistMetaPurchase(f.tx, user.id, { ...purchase, orderId: "renewal", amount: 1979, plan: "SCALE" });
    await persistMetaPurchase(f.tx, user.id, { ...purchase, orderId: "missing", amount: null, plan: "START" });
    const event = f.events[2];
    assert.equal(event.occurredAt, paidAt);
    assert.equal((event.payload as { event_time: number }).event_time, Math.floor(paidAt.getTime() / 1000));
    assert.deepEqual((event.payload as { custom_data: unknown }).custom_data, { content_name: "Pro", value: 82.9, currency: "BRL" });
    assert.equal(f.events.length, 5);
    assert.equal(f.events[4].recoverOrderId, "missing");
    await persistMetaPurchase(f.tx, user.id);
  });

  it("bloqueia novas intenções quando desabilitado e valida valor monetário", async () => {
    process.env.META_CONVERSIONS_ENABLED = "false";
    const f = fixture();
    await persistMetaRegistration(f.tx, user, context);
    await persistMetaConnection(f.tx, user.id, "SHOPEE");
    await persistMetaPurchase(f.tx, user.id, { orderId: "o", amount: 10, paidAt: new Date(), plan: "PRO" });
    assert.equal(f.events.length, 0);
    for (const value of [null, undefined, {}, "", "abc", "1,50", "-1", "1.999", 0, -1, Infinity, Number.MAX_VALUE]) assert.equal(metaAmount(value), null);
    assert.equal(metaAmount("97.90"), 97.9); assert.equal(metaAmount(197.9), 197.9);
    process.env.META_CONVERSIONS_ENABLED = "true"; process.env.META_PIXEL_ENABLED = "false";
    assert.equal(META_CONVERSIONS_ENABLED(), false);
  });
});

describe("Meta delivery", () => {
  function setup(overrides: Record<string, unknown> = {}) {
    const calls: unknown[][] = [];
    const event = { id: "reg_u1", consent: consent(), occurredAt: new Date(), attempts: 1, payload: { event_name: "CompleteRegistration", custom_data: {} }, recoverOrderId: null, ...overrides };
    let claimed = true;
    const repository = {
      pendingBrowser: async (id: string) => { calls.push(["pending", id]); return []; },
      acknowledgeBrowser: async (...args: unknown[]) => { calls.push(["ack", ...args]); },
      claim: async () => claimed ? { owner: "owner", event } : null,
      load: async () => event,
      finish: async (...args: unknown[]) => { calls.push(["finish", ...args]); },
      resolveAmount: async (...args: unknown[]) => { calls.push(["resolve", ...args]); },
    };
    const gateway = { send: async (payload: unknown) => { calls.push(["send", payload]); } };
    const cakto = { retrieveOrder: async () => ({ id: "order", status: "paid", amount: "197.90" }) };
    const service = new MetaConversionsService(repository as never, gateway, cakto as never);
    return { service, calls, event, gateway, cakto, unclaim: () => { claimed = false; } };
  }
  it("envia uma vez, respeita claim e delega metadados de navegador", async () => {
    const f = setup();
    await f.service.pendingBrowser("u1"); await f.service.acknowledgeBrowser("u1", ["reg_u1"]);
    await f.service.dispatch("reg_u1");
    assert.equal(f.calls.filter(c => c[0] === "send").length, 1);
    assert.deepEqual(f.calls[f.calls.length - 1], ["finish", "reg_u1", "owner", "sent"]);
    f.unclaim(); await f.service.dispatch("reg_u1");
    process.env.META_CONVERSIONS_ENABLED = "false"; await f.service.dispatch("reg_u1");
    assert.equal(f.calls.filter(c => c[0] === "send").length, 1);
  });
  it("revalida consentimento e janela de eventos", async () => {
    for (const changes of [{ marketing: false }, { expiresAt: new Date(0) }, { policyVersion: "old" }, { bannerVersion: "old" }]) {
      const f = setup({ consent: { ...consent(), ...changes } }); await f.service.dispatch("reg_u1");
      assert.deepEqual(f.calls[f.calls.length - 1], ["finish", "reg_u1", "owner", "suppressed", "consent"]);
    }
    for (const occurredAt of [new Date(0), new Date(Date.now() + 120_000)]) {
      const f = setup({ occurredAt }); await f.service.dispatch("reg_u1");
      assert.deepEqual(f.calls[f.calls.length - 1], ["finish", "reg_u1", "owner", "failed", "event_time"]);
    }
  });
  it("recupera valor do provedor uma vez antes de entregar", async () => {
    const f = setup({ recoverOrderId: "order" }); await f.service.dispatch("purchase");
    const resolved = f.calls.find(c => c[0] === "resolve");
    assert.deepEqual(resolved?.[3], { event_name: "CompleteRegistration", custom_data: { value: 197.9 } });
    assert.deepEqual(f.calls.find(c => c[0] === "send")?.[1], resolved?.[3]);
  });
  it("recusa cobrança não confirmada, identidade divergente e valor inválido", async () => {
    for (const order of [{ id: "other", status: "paid", amount: "10" }, { id: "order", status: "pending", amount: "10" }, { id: "order", status: "paid", amount: "bad" }]) {
      const f = setup({ recoverOrderId: "order" }); f.cakto.retrieveOrder = async () => order;
      await f.service.dispatch("purchase");
      assert.deepEqual(f.calls[f.calls.length - 1], ["finish", "purchase", "owner", "failed", "payment_not_confirmed"]);
      assert.equal(f.calls.some(c => c[0] === "send"), false);
    }
  });
  it("retries transitórios preservam o ID e erros permanentes não vazam dados", async () => {
    for (const error of [new MetaDeliveryError("http_429", true), new Error("secret provider body")]) {
      const f = setup(); f.gateway.send = async () => { throw error; };
      await assert.rejects(f.service.dispatch("reg_u1"), MetaDeliveryError);
      assert.equal(f.calls[f.calls.length - 1]?.[3], "pending");
      assert.equal(JSON.stringify(f.calls).includes("secret provider body"), false);
    }
    for (const [attempts, error] of [[10, new MetaDeliveryError("http_503", true)], [1, new MetaDeliveryError("http_400", false)]] as const) {
      const f = setup({ attempts }); f.gateway.send = async () => { throw error; };
      await f.service.dispatch("reg_u1"); assert.equal(f.calls[f.calls.length - 1]?.[3], "failed");
    }
  });
});

describe("Meta gateway", () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  it("usa bearer, versão e test_event_code sem token na URL", async () => {
    process.env.META_CONVERSIONS_ACCESS_TOKEN = "secret";
    process.env.META_CONVERSIONS_TEST_EVENT_CODE = "TEST49816";
    process.env.META_CONVERSIONS_API_VERSION = "v25.0";
    process.env.NODE_ENV = "production"; process.env.APP_ENV = "staging";
    global.fetch = async (url, options) => {
      assert.equal(String(url), "https://graph.facebook.com/v25.0/1142458787308695/events");
      assert.equal((options?.headers as Record<string, string>).Authorization, "Bearer secret");
      assert.deepEqual(JSON.parse(String(options?.body)), { data: [{ event_id: "reg_u1" }], test_event_code: "TEST49816" });
      return new Response(JSON.stringify({ events_received: 1 }));
    };
    await new MetaConversionsGateway().send({ event_id: "reg_u1" });
    delete process.env.META_CONVERSIONS_TEST_EVENT_CODE; delete process.env.META_CONVERSIONS_API_VERSION;
    global.fetch = async (_url, options) => { assert.equal(JSON.parse(String(options?.body)).test_event_code, undefined); return new Response('{"events_received":1}'); };
    await new MetaConversionsGateway().send({});
  });
  it("recusa configuração ausente/inválida e teste em produção", async () => {
    const gateway = new MetaConversionsGateway();
    await assert.rejects(gateway.send({}), { code: "configuration" });
    process.env.META_CONVERSIONS_ACCESS_TOKEN = "secret";
    process.env.META_PIXEL_ID = "invalid"; await assert.rejects(gateway.send({}), { code: "configuration" });
    process.env.META_PIXEL_ID = "1142458787308695"; process.env.META_CONVERSIONS_API_VERSION = "bad";
    await assert.rejects(gateway.send({}), { code: "configuration" });
    delete process.env.META_CONVERSIONS_API_VERSION;
    process.env.NODE_ENV = "production"; process.env.META_CONVERSIONS_TEST_EVENT_CODE = "TEST49816"; delete process.env.APP_ENV;
    await assert.rejects(gateway.send({}), { code: "test_code_in_production" });
  });
  it("classifica HTTP, timeout, JSON inválido e resposta sem aceitação", async () => {
    process.env.META_CONVERSIONS_ACCESS_TOKEN = "secret";
    const gateway = new MetaConversionsGateway();
    for (const status of [400, 401, 429, 500]) {
      global.fetch = async () => new Response("sensitive body", { status });
      await assert.rejects(gateway.send({}), (error: unknown) => error instanceof MetaDeliveryError && error.code === `http_${status}` && error.retryable === (status >= 500 || status === 429));
    }
    global.fetch = async () => { throw new Error("secret"); }; await assert.rejects(gateway.send({}), { code: "network" });
    global.fetch = async () => new Response("bad"); await assert.rejects(gateway.send({}), { code: "invalid_response" });
    global.fetch = async () => new Response("{}"); await assert.rejects(gateway.send({}), { code: "not_accepted" });
  });
});

describe("Meta policy boundaries", () => {
  it("permite consentimento vinculado e bloqueia mudança de titular antes do envio", async () => {
    const { allowsMetaMarketing, buildMetaPayload, metaPlanName } = await import("@orbmetrics/core/meta-conversions/meta-conversions.policy");
    assert.equal(allowsMetaMarketing(null, "u1"), false);
    assert.equal(allowsMetaMarketing({ ...consent(), userId: "u1" }, "u1"), true);
    assert.equal(allowsMetaMarketing({ ...consent(), userId: "u2" }, "u1"), false);
    assert.equal(metaPlanName("UNKNOWN"), "UNKNOWN");
    process.env.FRONTEND_URL = "https://credential:secret@orbmetrics.example/?token=secret";
    process.env.COOKIE_CONSENT_POLICY_VERSION = "custom"; process.env.COOKIE_CONSENT_BANNER_VERSION = "custom";
    assert.equal(allowsMetaMarketing({ ...consent(), policyVersion: "custom", bannerVersion: "custom" }, "u1"), true);
    for (const phoneNumber of ["+55 11 99999 0000", "(11) 5555-0000", "1", "1234567890123456", ""]) {
      const payload = buildMetaPayload({ user: { ...user, phoneNumber }, attribution: { fbp: null, fbc: null }, eventId: "reg_u1", eventName: "CompleteRegistration", customData: {}, occurredAt: new Date(), path: "/register" });
      assert.equal(payload.event_source_url, "https://orbmetrics.example/register");
    }
  });
  it("revalida a revogação enquanto recupera o valor do pagamento", async () => {
    let delivered = false; let finalStatus: string | undefined;
    const event = { userId: "u1", consent: consent(), occurredAt: new Date(), attempts: 1, payload: { custom_data: {} }, recoverOrderId: "order" };
    const service = new MetaConversionsService({ claim: async () => ({ owner: "owner", event }), load: async () => ({ ...event, consent: { ...consent(), marketing: false } }), resolveAmount: async () => undefined, finish: async (_id: string, _owner: string, status: string) => { finalStatus = status; } } as never,
      { send: async () => { delivered = true; } }, { retrieveOrder: async () => ({ id: "order", status: "paid", amount: "10" }) } as never);
    await service.dispatch("purchase"); assert.equal(delivered, false); assert.equal(finalStatus, "suppressed");
  });
});


describe("Meta vendor configuration", () => {
  it("usa a mesma semântica de habilitação do vendor de consentimento", () => {
    for (const value of ["false", "0", "off", "no", "invalid"]) {
      process.env.META_PIXEL_ENABLED = value; assert.equal(META_CONVERSIONS_ENABLED(), false);
    }
    for (const value of ["true", "1", "yes", "on", " TRUE ", ""]) {
      process.env.META_PIXEL_ENABLED = value; assert.equal(META_CONVERSIONS_ENABLED(), true);
    }
    delete process.env.META_PIXEL_ENABLED; assert.equal(META_CONVERSIONS_ENABLED(), true);
    delete process.env.META_PIXEL_ID; assert.equal(META_CONVERSIONS_ENABLED(), false);
  });
});

describe("Meta sem clique no aviso", () => {
  it("cria política automática e eventos de cadastro/trial na mesma transação", async () => {
    const f = fixture();
    let preference: Record<string, unknown> | null = null;
    const history: Record<string, unknown>[] = [];
    const inserted: Record<string, unknown>[] = [];
    const tx = {
      ...f.tx,
      cookieConsentPreference: {
        createManyAndReturn: async ({ data }: { data: Record<string, unknown>[] }) => {
          if (!preference) {
            inserted.push(...data);
            preference = { id: "c1", ...data[0] };
            return [preference];
          }
          return [];
        },
        findUnique: async () => preference,
      },
      cookieConsentEvent: { create: async ({ data }: { data: Record<string, unknown> }) => { history.push(data); } },
    };
    await persistMetaRegistration(tx as never, user, context);
    assert.deepEqual(f.events.map(event => event.id), ["reg_u1", "trial_u1"]);
    assert.equal(history.length, 1);
    assert.equal(history[0].action, "AUTO_DEFAULT");
    assert.equal(history[0].marketing, true);
    assert.equal(history[0].preferences, false);
    assert.equal(history[0].userId, "u1");
    assert.equal(history[0].pagePath, "/register");
    assert.equal("email" in history[0], false);
    await persistMetaRegistration(tx as never, user, context);
    assert.equal(history.length, 1, "não registra aceitação nem duplica o cadastro ao repetir");
    assert.equal(inserted[0].userId, null, "a política padrão é da visita, não uma aceitação pessoal");
    await persistMetaRegistration(tx as never, { ...user, id: "u2" }, context);
    assert.ok(f.events.some(event => event.id === "reg_u2"), "uma nova conta no mesmo navegador também funciona sem clicar");
  });

  it("recusa explícita concorrente vence a criação automática", async () => {
    const f = fixture();
    const tx = { ...f.tx, cookieConsentPreference: {
      createManyAndReturn: async () => [],
      findUnique: async () => ({ ...consent(), marketing: false }),
    }, cookieConsentEvent: { create: async () => { throw new Error("não deve registrar automático"); } } };
    await persistMetaRegistration(tx as never, user, context);
    assert.equal(f.events.length, 0);
  });

  it("a recusa local impede o fallback mesmo se a gravação anterior no servidor falhou", async () => {
    const f = fixture();
    await persistMetaRegistration(f.tx, user, { ...context, metaMarketingDisabled: true });
    assert.equal(f.events.length, 0);
  });

  it("prazo automático segue configuração, com fallback para valores inválidos", async () => {
    const { automaticTrackingPreference } = await import("@orbmetrics/core/meta-conversions/meta-conversions.policy");
    const now = new Date("2026-10-31T12:00:00Z");
    process.env.COOKIE_CONSENT_MAX_AGE_DAYS = "10";
    process.env.COOKIE_CONSENT_RETENTION_DAYS = "20";
    const preference = automaticTrackingPreference(now);
    assert.equal(preference.expiresAt.getTime() - now.getTime(), 10 * 86400_000);
    assert.equal(preference.retentionUntil.getTime() - now.getTime(), 20 * 86400_000);
    process.env.COOKIE_CONSENT_MAX_AGE_DAYS = "0";
    process.env.COOKIE_CONSENT_RETENTION_DAYS = "invalid";
    assert.equal(automaticTrackingPreference(now).expiresAt.getTime() - now.getTime(), 365 * 86400_000);
    delete process.env.COOKIE_CONSENT_MAX_AGE_DAYS; delete process.env.COOKIE_CONSENT_RETENTION_DAYS;
    assert.ok(automaticTrackingPreference().retentionUntil > new Date());
  });
});

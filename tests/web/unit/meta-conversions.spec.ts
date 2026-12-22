import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { metaAttributionFromRequest } from "../../../apps/web/lib/meta-attribution-server";

beforeEach(() => { vi.resetModules(); delete window.fbq; delete window._fbq; document.querySelectorAll("#meta-pixel-script").forEach(n => n.remove()); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const registration = { eventName: "CompleteRegistration" as const, eventId: "reg_u1", customData: { content_name: "cadastro" } };
const trial = { eventName: "StartTrial" as const, eventId: "trial_u1", customData: { value: 0, currency: "BRL", predicted_ltv: 97.9 } };
const connection = { eventName: "ContaConectada" as const, eventId: "conn_u1_shopee", customData: { marketplace: "shopee" } };
async function init() {
  const meta = await import("../../../apps/web/lib/meta-pixel");
  meta.setMetaPixelTrackingAllowed(true);
  const loading = meta.ensureMetaPixelForMarketing("1142458787308695");
  document.getElementById("meta-pixel-script")?.dispatchEvent(new Event("load"));
  await loading;
  return meta;
}

describe("Meta browser conversions", () => {
  it("usa nomes/payloads e IDs exatos confirmados pelo backend", async () => {
    const meta = await init();
    for (const event of [registration, trial, connection]) expect(meta.trackMetaBrowserEvent(event)).toBe(true);
    expect(window.fbq?.queue).toContainEqual(["track", "CompleteRegistration", { content_name: "cadastro" }, { eventID: "reg_u1" }]);
    expect(window.fbq?.queue).toContainEqual(["track", "StartTrial", trial.customData, { eventID: "trial_u1" }]);
    expect(window.fbq?.queue).toContainEqual(["trackCustom", "ContaConectada", connection.customData, { eventID: "conn_u1_shopee" }]);
    expect(meta.trackMetaBrowserEvent({ ...registration, eventName: "Purchase" as never })).toBe(false);
    meta.setMetaPixelTrackingAllowed(false); expect(meta.trackMetaBrowserEvent(trial)).toBe(false);
  });
  it("não emite sem inicialização, SDK ou consentimento", async () => {
    const meta = await import("../../../apps/web/lib/meta-pixel");
    expect(meta.trackMetaBrowserEvent(registration)).toBe(false);
    meta.setMetaPixelTrackingAllowed(true); expect(meta.trackMetaBrowserEvent(registration)).toBe(false);
    await init(); delete window.fbq; expect(meta.trackMetaBrowserEvent(registration)).toBe(false);
  });
  it("busca estado autenticado, serializa concorrência e confirma sem duplicar no browser", async () => {
    await init();
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify([registration, trial, connection])));
    vi.stubGlobal("fetch", fetch);
    const { flushMetaConversions } = await import("../../../apps/web/lib/meta-conversions");
    await Promise.all([flushMetaConversions("1142458787308695"), flushMetaConversions("1142458787308695")]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ eventIds: ["reg_u1", "trial_u1", "conn_u1_shopee"] });
    fetch.mockImplementation(async (_url, options) => options?.method === "POST" ? new Response("{}") : new Response(JSON.stringify([registration])));
    await flushMetaConversions("1142458787308695");
    expect(window.fbq?.queue?.filter(args => args[1] === "CompleteRegistration")).toHaveLength(1);
  });
  it("falhas e ausência de eventos não quebram navegação", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("[]")).mockResolvedValueOnce(new Response("", { status: 401 })).mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetch);
    const { flushMetaConversions } = await import("../../../apps/web/lib/meta-conversions");
    for (let i = 0; i < 3; i++) await expect(flushMetaConversions("pixel")).resolves.toBeUndefined();
    expect(document.getElementById("meta-pixel-script")).toBeNull();
  });
  it("revogação impede evento e ack mesmo com payload pendente", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify([registration])));
    vi.stubGlobal("fetch", fetch);
    const { flushMetaConversions } = await import("../../../apps/web/lib/meta-conversions");
    await flushMetaConversions("pixel"); expect(fetch).toHaveBeenCalledTimes(1);
    expect(window.fbq).toBeUndefined();
  });
  it("SDK bloqueado tem prazo limitado e permite retry posterior", async () => {
    vi.useFakeTimers();
    const meta = await import("../../../apps/web/lib/meta-pixel"); meta.setMetaPixelTrackingAllowed(true);
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify([registration]))));
    const { flushMetaConversions } = await import("../../../apps/web/lib/meta-conversions");
    const promise = flushMetaConversions("pixel");
    await vi.advanceTimersByTimeAsync(1501); await expect(promise).resolves.toBeUndefined();
    expect(window.fbq?.queue?.some(args => args[1] === "CompleteRegistration")).toBe(false);
  });
});

describe("BFF attribution cookies", () => {
  it("captura cookies válidos e mantém ausência sem substituição", () => {
    const request = new NextRequest("https://orbmetrics.example/api/auth/verify-login", { headers: { cookie: "orbmetrics_cookie_subject=subject-1234567890; _fbp=fb.1.1793400000000.123; _fbc=fb.1.1793400000000.click" } });
    expect(metaAttributionFromRequest(request)).toEqual({ metaMarketingDisabled: false, metaSubjectId: "subject-1234567890", metaFbp: "fb.1.1793400000000.123", metaFbc: "fb.1.1793400000000.click" });
    expect(metaAttributionFromRequest(new NextRequest("https://orbmetrics.example"))).toEqual({ metaMarketingDisabled: false, metaSubjectId: undefined, metaFbp: undefined, metaFbc: undefined });
    expect(metaAttributionFromRequest(new NextRequest("https://orbmetrics.example", { headers: { cookie: "orbmetrics_cookie_subject=x; _fbp=invalid" } })).metaSubjectId).toBeUndefined();
  });

  it("omite cada cookie de atribuição inválido independentemente", () => {
    const attribution = metaAttributionFromRequest(
      new NextRequest("https://orbmetrics.example", {
        headers: {
          cookie:
            "orbmetrics_cookie_subject=short; _fbp=bad; _fbc=fb.1.1793400000000.invalid/value",
        },
      }),
    );

    expect(attribution.metaSubjectId).toBeUndefined();
    expect(attribution.metaFbp).toBeUndefined();
    expect(attribution.metaFbc).toBeUndefined();
    expect(attribution.metaMarketingDisabled).toBe(false);
  });
});


it("o BFF transmite a desativação de marketing mesmo sem preferência salva no servidor", () => {
  const request = new NextRequest("https://orbmetrics.example", { headers: { cookie: "orbmetrics_tracking_marketing=0" } });
  expect(metaAttributionFromRequest(request).metaMarketingDisabled).toBe(true);
});

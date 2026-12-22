import { beforeEach, describe, expect, it, vi } from "vitest";

describe("Meta Pixel e desativação", () => {
  beforeEach(() => {
    vi.resetModules();
    document.querySelectorAll("#meta-pixel-script").forEach((node) => node.remove());
    delete window.fbq;
    delete window._fbq;
  });

  it("não carrega o script nem dispara eventos quando marketing está desligado", async () => {
    const meta = await import("../../../apps/web/lib/meta-pixel");
    await meta.ensureMetaPixelForMarketing("pixel-1");
    meta.metaPixelPageView();
    meta.trackMetaBrowserEvent({ eventName: "CompleteRegistration", eventId: "reg_user-1", customData: { content_name: "cadastro" } });
    expect(document.getElementById("meta-pixel-script")).toBeNull();
    expect(window.fbq).toBeUndefined();
  });

  it("carrega na primeira visita e interrompe eventos após a desativação", async () => {
    const meta = await import("../../../apps/web/lib/meta-pixel");
    meta.setMetaPixelTrackingAllowed(true);
    const loading = meta.ensureMetaPixelForMarketing("pixel-1");
    document.getElementById("meta-pixel-script")?.dispatchEvent(new Event("load"));
    await loading;
    expect(window.fbq?.queue).toContainEqual(["init", "pixel-1"]);
    expect(window.fbq?.queue).toContainEqual(["track", "PageView"]);

    meta.setMetaPixelTrackingAllowed(false);
    const count = window.fbq?.queue?.length;
    expect(window.fbq?.queue).toContainEqual(["consent", "revoke"]);
    meta.metaPixelPageView();
    meta.trackMetaBrowserEvent({ eventName: "CompleteRegistration", eventId: "reg_user-1", customData: { content_name: "cadastro" } });
    expect(window.fbq?.queue).toHaveLength(count);
  });

  it("não inicializa se a pessoa desativa enquanto o script carrega", async () => {
    const meta = await import("../../../apps/web/lib/meta-pixel");
    meta.setMetaPixelTrackingAllowed(true);
    const loading = meta.ensureMetaPixelForMarketing("pixel-1");
    meta.setMetaPixelTrackingAllowed(false);
    document.getElementById("meta-pixel-script")?.dispatchEvent(new Event("load"));
    await loading;
    expect(window.fbq?.queue).not.toContainEqual(["init", "pixel-1"]);
  });

  it("retoma a medição após uma escolha positiva sem inicializar o pixel duas vezes", async () => {
    const meta = await import("../../../apps/web/lib/meta-pixel");
    meta.setMetaPixelTrackingAllowed(true);
    const loading = meta.ensureMetaPixelForMarketing("pixel-1");
    document.getElementById("meta-pixel-script")?.dispatchEvent(new Event("load"));
    await loading;
    meta.setMetaPixelTrackingAllowed(false);
    meta.setMetaPixelTrackingAllowed(true);
    await meta.ensureMetaPixelForMarketing("pixel-1");
    meta.metaPixelPageView();
    meta.trackMetaBrowserEvent({ eventName: "CompleteRegistration", eventId: "reg_user-1", customData: { content_name: "cadastro" } });
    meta.metaPixelPricingEvents({ plan: "PRO", billing: "monthly", value: 99, currency: "BRL" });
    expect(window.fbq?.queue?.filter(([command]) => command === "init")).toHaveLength(1);
    expect(window.fbq?.queue).toContainEqual(["consent", "grant"]);
    expect(window.fbq?.queue).toContainEqual(["track", "CompleteRegistration", { content_name: "cadastro" }, { eventID: "reg_user-1" }]);
    expect(window.fbq?.queue).toContainEqual(["track", "AddToCart", expect.any(Object)]);
    expect(window.fbq?.queue).toContainEqual(["track", "InitiateCheckout", expect.any(Object)]);
  });

  it("não envia eventos de preço quando marketing está desativado", async () => {
    const meta = await import("../../../apps/web/lib/meta-pixel");
    meta.metaPixelPricingEvents({ plan: "PRO", billing: "annual", value: 999, currency: "BRL" });
    expect(window.fbq).toBeUndefined();
  });
});

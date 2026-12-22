import { beforeEach, describe, expect, it, vi } from "vitest";

describe("Google Tag Manager após escolha explícita", () => {
  beforeEach(() => {
    vi.resetModules();
    document.querySelectorAll("#google-tag-manager-script").forEach((node) => node.remove());
    window.dataLayer = undefined;
    window.sessionStorage.clear();
  });

  it("descarta eventos anteriores à ativação e envia apenas os seguintes", async () => {
    const gtm = await import("../../../apps/web/lib/google-tag-manager");
    gtm.googleTagManagerTrackEvent("cadastro_sucesso", { method: "email" });
    expect(window.dataLayer).toBeUndefined();
    expect(window.sessionStorage.getItem("orbmetrics.gtm.pendingEvents")).toBeNull();

    gtm.bootstrapGoogleTagManager("GTM-1");
    expect(document.getElementById("google-tag-manager-script")).toBeTruthy();
    expect(window.dataLayer?.some((event) => event.event === "cadastro_sucesso")).toBe(false);

    gtm.googleTagManagerTrackEvent("pricing_viewed");
    expect(window.dataLayer?.some((event) => event.event === "pricing_viewed")).toBe(true);
    gtm.disableGoogleTagManager();
    const count = window.dataLayer?.length;
    gtm.googleTagManagerTrackEvent("after_opt_out");
    expect(window.dataLayer).toHaveLength(count);
  });
});

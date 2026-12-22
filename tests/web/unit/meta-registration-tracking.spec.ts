import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ flush: vi.fn(), gtm: vi.fn() }));
vi.mock("@/lib/meta-conversions", () => ({ flushMetaConversions: mocks.flush }));
vi.mock("@/lib/google-tag-manager", () => ({ bootstrapGoogleTagManager: vi.fn(), disableGoogleTagManager: vi.fn(), googleTagManagerTrackEvent: mocks.gtm }));
vi.mock("@/lib/posthog-client", () => ({ bootstrapPosthogClient: vi.fn(), captureEvent: vi.fn(), capturePageview: vi.fn(), shutdownPosthogClient: vi.fn(), resetPosthogIdentity: vi.fn(), trackDomain: vi.fn(), identifyUser: vi.fn(), setMarketplaceGroup: vi.fn(), isPosthogActive: vi.fn() }));
import { trackEmailRegistrationConfirmed } from "../../../apps/web/lib/analytics-vendors";
beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
describe("cadastro confirmado e tracking", () => {
  it("usa o fluxo confirmado para email e social e aguarda entrega antes da navegação", async () => {
    for (const method of [undefined, "social"] as const) {
      const result = trackEmailRegistrationConfirmed({ marketingAllowed: true, metaPixelId: "pixel", method });
      await vi.advanceTimersByTimeAsync(300); await result;
      expect(mocks.flush).toHaveBeenCalledWith("pixel");
      expect(mocks.gtm).toHaveBeenCalledWith("cadastro_sucesso", { method: method ?? "email_verification" });
    }
  });
  it("não envia sem consentimento ou vendor e falha do tracking não impede cadastro", async () => {
    await trackEmailRegistrationConfirmed({ marketingAllowed: false, metaPixelId: "pixel" });
    await trackEmailRegistrationConfirmed({ marketingAllowed: true });
    expect(mocks.flush).not.toHaveBeenCalled();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.flush.mockRejectedValueOnce(new Error("SDK unavailable"));
    await expect(trackEmailRegistrationConfirmed({ marketingAllowed: true, metaPixelId: "pixel" })).resolves.toBeUndefined();
    error.mockRestore();
  });
});

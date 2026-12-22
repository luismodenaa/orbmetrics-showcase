import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CookieConsentConfigResponse,
  CookieConsentResponse,
} from "../../../apps/web/lib/cookie-consent.types";

const mocks = vi.hoisted(() => ({
  fetchConfig: vi.fn(),
  fetchConsent: vi.fn(),
  saveConsent: vi.fn(),
  bootstrapGtm: vi.fn(),
  bootstrapPosthog: vi.fn(),
  ensureMeta: vi.fn(),
  setMetaAllowed: vi.fn(),
  disablePosthog: vi.fn(),
  capture: vi.fn(),
  push: vi.fn(),
  pricing: vi.fn(),
  flush: vi.fn(),
  user: null as { id: string } | null,
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/cookie-consent-api", () => ({
  fetchCookieConsentConfig: mocks.fetchConfig,
  fetchCookieConsent: mocks.fetchConsent,
  saveCookieConsent: mocks.saveConsent,
}));
vi.mock("@/lib/cookie-consent-subject", () => ({
  getOrCreateCookieConsentSubjectId: () => "subject-1234567890",
}));
vi.mock("@/store/auth.store", () => ({
  useAuthStore: (selector: (state: { user: { id: string } | null }) => unknown) => selector({ user: mocks.user }),
}));
vi.mock("@/lib/analytics-vendors", () => ({
  bootstrapGoogleTagManagerVendor: mocks.bootstrapGtm,
  bootstrapPosthog: mocks.bootstrapPosthog,
  capturePosthogEvent: mocks.capture,
  disablePosthog: mocks.disablePosthog,
}));
vi.mock("@/lib/meta-conversions", () => ({ flushMetaConversions: mocks.flush }));
vi.mock("@/lib/meta-pixel", () => ({
  ensureMetaPixelForMarketing: mocks.ensureMeta,
  setMetaPixelTrackingAllowed: mocks.setMetaAllowed,
  metaPixelPricingEvents: mocks.pricing,
}));
vi.mock("@/components/cookie-consent/cookie-consent-route-tracker", () => ({
  CookieConsentRouteTracker: () => null,
}));
vi.mock("@/components/cookie-consent/cookie-consent-banner", () => ({
  CookieConsentBanner: ({ visible, preferencesOpen, onAcceptAll, onSaveCustom, onClose, onDraftChange }: {
    visible: boolean;
    preferencesOpen: boolean;
    onAcceptAll: () => void;
    onSaveCustom: () => void;
    onClose: () => void;
    onDraftChange: (key: "analytics" | "marketing" | "preferences", value: boolean) => void;
  }) => visible ? (
    <div>
      {preferencesOpen ? (
        <>
          Preferências abertas
          <button onClick={() => onDraftChange("analytics", false)}>Desligar analytics</button>
          <button onClick={() => onDraftChange("marketing", false)}>Desligar marketing</button>
          <button onClick={() => onDraftChange("analytics", true)}>Ligar analytics</button>
          <button onClick={() => onDraftChange("marketing", true)}>Ligar marketing</button>
          <button onClick={onSaveCustom}>Salvar</button>
          <button onClick={onClose}>Fechar</button>
        </>
      ) : <button onClick={onAcceptAll}>Continuar</button>}
    </div>
  ) : null,
}));

import { CookieConsentProvider } from "../../../apps/web/components/cookie-consent/cookie-consent-provider";
import { useCookieConsent } from "../../../apps/web/components/cookie-consent/cookie-consent-context";

function PricingAction() {
  const { navigatePricingWithMarketing } = useCookieConsent();
  return <button onClick={() => void navigatePricingWithMarketing({ href: "/register", plan: "PRO", billing: "monthly", valueBrl: 99 })}>Escolher plano</button>;
}

const config: CookieConsentConfigResponse = {
  policyVersion: "1",
  bannerVersion: "1",
  consentMaxAgeDays: 365,
  categories: [],
  vendors: {
    metaPixel: { key: "meta", label: "Meta", category: "marketing", enabled: true, id: "pixel-1" },
    posthog: { key: "posthog", label: "PostHog", category: "analytics", enabled: true, id: "ph-1" },
    googleTagManager: { key: "gtm", label: "GTM", category: "analytics", enabled: true, id: "GTM-1" },
  },
};

const firstVisit: CookieConsentResponse = {
  subjectId: "subject-1234567890",
  hasStoredConsent: false,
  isExpired: false,
  requiresRenewal: false,
  categories: { necessary: true, analytics: false, marketing: false, preferences: false },
  policyVersion: "1",
  bannerVersion: "1",
  lastAction: null,
  expiresAt: null,
  updatedAt: null,
};

describe("ativação automática de Meta e PostHog", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user = null;
    window.localStorage.clear();
    mocks.fetchConfig.mockResolvedValue(config);
    mocks.bootstrapPosthog.mockResolvedValue(undefined);
    mocks.ensureMeta.mockResolvedValue(undefined);
    mocks.fetchConsent.mockResolvedValue(firstVisit);
    mocks.saveConsent.mockImplementation(async (body: { action: string; categories?: { analytics: boolean; marketing: boolean; preferences: boolean } }) => ({
      ...firstVisit,
      hasStoredConsent: true,
      lastAction: body.action,
      categories: {
        necessary: true,
        ...(body.action === "ACCEPT_ALL"
          ? { analytics: true, marketing: true, preferences: true }
          : body.categories ?? { analytics: false, marketing: false, preferences: false }),
      },
    }));
  });

  it("entrega metadados persistidos após autenticação sem depender do callback na URL", async () => {
    mocks.user = { id: "user-1" };
    mocks.fetchConsent.mockResolvedValue({ ...firstVisit, hasStoredConsent: true, categories: { necessary: true, marketing: true, analytics: false, preferences: false } });
    render(<CookieConsentProvider><div>Conta autenticada</div></CookieConsentProvider>);
    await waitFor(() => expect(mocks.flush).toHaveBeenCalledWith("pixel-1"));
  });

  it("sincroniza recusa local antes de aguardar a configuração do servidor", () => {
    document.cookie = "orbmetrics_tracking_marketing=;path=/;max-age=0";
    window.localStorage.setItem("orbmetrics.tracking.preferences", JSON.stringify({ analytics: false, marketing: false, preferences: false }));
    mocks.fetchConfig.mockReturnValue(new Promise(() => undefined));
    render(<CookieConsentProvider><div>Carregando</div></CookieConsentProvider>);
    expect(document.cookie).toContain("orbmetrics_tracking_marketing=0");
    expect(mocks.flush).not.toHaveBeenCalled();
  });

  it("registro automático libera Meta sem clicar, mantém o aviso e não habilita Google", async () => {
    mocks.user = { id: "user-1" };
    window.localStorage.setItem("orbmetrics.tracking.preferences", JSON.stringify({ analytics: true, marketing: true, preferences: false }));
    mocks.fetchConsent.mockResolvedValue({ ...firstVisit, hasStoredConsent: true, lastAction: "AUTO_DEFAULT", categories: { necessary: true, analytics: true, marketing: true, preferences: false } });
    render(<CookieConsentProvider><div>Conta autenticada</div></CookieConsentProvider>);
    await waitFor(() => expect(mocks.flush).toHaveBeenCalledWith("pixel-1"));
    expect(screen.getByText("Continuar")).toBeTruthy();
    expect(mocks.saveConsent).not.toHaveBeenCalled();
    expect(mocks.bootstrapGtm).toHaveBeenCalledWith(config.vendors.googleTagManager, false);
  });

  it("ativa Meta e replay na primeira visita; o aviso só oferece continuar", async () => {
    mocks.fetchConsent.mockResolvedValue(firstVisit);
    render(<CookieConsentProvider><div>Página pública</div></CookieConsentProvider>);

    await waitFor(() => {
      expect(mocks.ensureMeta).toHaveBeenCalledWith("pixel-1");
      expect(mocks.bootstrapPosthog).toHaveBeenCalledWith(config.vendors.posthog, true, null);
    });
    expect(mocks.setMetaAllowed).toHaveBeenCalledWith(true);
    expect(mocks.bootstrapGtm).toHaveBeenCalledWith(config.vendors.googleTagManager, false);
    expect(screen.getByText("Continuar")).toBeTruthy();
    expect(screen.queryByText("Preferências abertas")).toBeNull();
    expect(screen.queryByText("Desligar marketing")).toBeNull();
    fireEvent.click(screen.getByText("Continuar"));
    await waitFor(() => {
      expect(mocks.saveConsent).toHaveBeenCalledWith(expect.objectContaining({ action: "ACCEPT_ALL" }));
      expect(mocks.bootstrapGtm).toHaveBeenCalledWith(config.vendors.googleTagManager, true);
    });
  });

  it("respeita a recusa anterior e permite reabrir as preferências", async () => {
    mocks.fetchConsent.mockResolvedValue({
      ...firstVisit,
      hasStoredConsent: true,
      lastAction: "REJECT_NON_ESSENTIAL",
    });
    render(<CookieConsentProvider><div>Página pública</div></CookieConsentProvider>);

    await waitFor(() => {
      expect(mocks.setMetaAllowed).toHaveBeenCalledWith(false);
      expect(mocks.bootstrapPosthog).toHaveBeenCalledWith(config.vendors.posthog, false, null);
    });
    expect(mocks.ensureMeta).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new CustomEvent("orbmetrics:open-cookie-preferences")));
    expect(await screen.findByText("Preferências abertas")).toBeTruthy();
  });

  it("desativa imediatamente Meta e PostHog pelo rodapé e mantém a escolha salva", async () => {
    render(<CookieConsentProvider><div>Página pública</div></CookieConsentProvider>);
    await waitFor(() => expect(mocks.ensureMeta).toHaveBeenCalled());
    act(() => window.dispatchEvent(new CustomEvent("orbmetrics:open-cookie-preferences")));
    fireEvent.click(screen.getByText("Desligar analytics"));
    fireEvent.click(screen.getByText("Desligar marketing"));
    fireEvent.click(screen.getByText("Salvar"));

    expect(mocks.setMetaAllowed).toHaveBeenCalledWith(false);
    expect(mocks.disablePosthog).toHaveBeenCalled();
    await waitFor(() => expect(mocks.saveConsent).toHaveBeenCalledWith(expect.objectContaining({
      action: "SAVE_CUSTOM",
      categories: { analytics: false, marketing: false, preferences: false },
    })));
    expect(window.localStorage.getItem("orbmetrics.tracking.preferences")).toContain('"marketing":false');
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it("salva escolha personalizada e pode fechar o painel", async () => {
    render(<CookieConsentProvider><div>Página pública</div></CookieConsentProvider>);
    await waitFor(() => expect(mocks.ensureMeta).toHaveBeenCalled());
    act(() => window.dispatchEvent(new CustomEvent("orbmetrics:open-cookie-preferences")));
    fireEvent.click(screen.getByText("Desligar marketing"));
    fireEvent.click(screen.getByText("Salvar"));
    await waitFor(() => expect(mocks.saveConsent).toHaveBeenCalledWith(expect.objectContaining({
      action: "SAVE_CUSTOM",
      categories: { analytics: true, marketing: false, preferences: false },
    })));
    act(() => window.dispatchEvent(new CustomEvent("orbmetrics:open-cookie-preferences")));
    fireEvent.click(screen.getByText("Fechar"));
    expect(screen.queryByText("Preferências abertas")).toBeNull();
  });

  it("reativa Meta, PostHog e Google após a escolha pelo rodapé", async () => {
    mocks.fetchConsent.mockResolvedValue({ ...firstVisit, hasStoredConsent: true, lastAction: "REJECT_NON_ESSENTIAL" });
    render(<CookieConsentProvider><div>Página pública</div></CookieConsentProvider>);
    await waitFor(() => expect(mocks.setMetaAllowed).toHaveBeenCalledWith(false));
    act(() => window.dispatchEvent(new CustomEvent("orbmetrics:open-cookie-preferences")));
    fireEvent.click(screen.getByText("Ligar analytics"));
    fireEvent.click(screen.getByText("Ligar marketing"));
    fireEvent.click(screen.getByText("Salvar"));
    await waitFor(() => {
      expect(mocks.saveConsent).toHaveBeenCalledWith(expect.objectContaining({
        action: "SAVE_CUSTOM",
        categories: { analytics: true, marketing: true, preferences: false },
      }));
      expect(mocks.ensureMeta).toHaveBeenCalledWith("pixel-1");
      expect(mocks.bootstrapPosthog).toHaveBeenCalledWith(config.vendors.posthog, true, null);
      expect(mocks.bootstrapGtm).toHaveBeenCalledWith(config.vendors.googleTagManager, true);
    });
  });

  it("envia o evento do plano para a Meta quando a preferência permite", async () => {
    render(<CookieConsentProvider><PricingAction /></CookieConsentProvider>);
    await waitFor(() => expect(mocks.ensureMeta).toHaveBeenCalled());
    fireEvent.click(screen.getByText("Escolher plano"));
    await waitFor(() => expect(mocks.pricing).toHaveBeenCalled());
    await waitFor(() => expect(mocks.push).toHaveBeenCalled());
  });
});

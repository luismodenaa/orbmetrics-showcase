import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pathname: "/",
  pageview: vi.fn(),
  event: vi.fn(),
  recording: vi.fn(),
  dashboard: vi.fn(),
  google: vi.fn(),
  meta: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));
vi.mock("@/lib/analytics-vendors", () => ({
  capturePosthogPageview: mocks.pageview,
  capturePosthogEvent: mocks.event,
}));
vi.mock("@/lib/posthog-client", () => ({ syncPosthogSessionRecording: mocks.recording }));
vi.mock("@/lib/posthog-dashboard-tracker", () => ({ trackDashboardRoute: mocks.dashboard }));
vi.mock("@/lib/google-tag-manager", () => ({ googleTagManagerPageView: mocks.google }));
vi.mock("@/lib/meta-pixel", () => ({ metaPixelPageView: mocks.meta }));

import { CookieConsentRouteTracker } from "../../../apps/web/components/cookie-consent/cookie-consent-route-tracker";

const enabled = {
  analyticsTrackingAllowed: true,
  isUserSession: false,
  googleAnalyticsAllowed: true,
  marketingTrackingAllowed: true,
  ready: true,
};

describe("rastreamento por rota", () => {
  afterEach(cleanup);
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.pathname = "/";
    window.history.replaceState({}, "", "/");
  });

  it("grava a rota inicial e cada navegação uma única vez", async () => {
    const view = render(<CookieConsentRouteTracker {...enabled} />);
    expect(mocks.recording).toHaveBeenCalledWith("/", false);
    expect(mocks.pageview).not.toHaveBeenCalled();
    mocks.pathname = "/pricing";
    window.history.replaceState({}, "", "/pricing?utm_source=meta");
    view.rerender(<CookieConsentRouteTracker {...enabled} />);
    await waitFor(() => expect(mocks.pageview).toHaveBeenCalledWith("/pricing?utm_source=meta"));
    expect(mocks.meta).toHaveBeenCalledTimes(1);
    expect(mocks.google).toHaveBeenCalledWith("/pricing?utm_source=meta");
    expect(mocks.dashboard).toHaveBeenCalledWith("/pricing");
    view.rerender(<CookieConsentRouteTracker {...enabled} marketingTrackingAllowed={false} />);
    expect(mocks.pageview).toHaveBeenCalledTimes(1);
  });

  it("reavalia a gravação quando o dashboard resolve a sessão", () => {
    mocks.pathname = "/dashboard/vendas";
    const view = render(<CookieConsentRouteTracker {...enabled} />);
    expect(mocks.recording).toHaveBeenLastCalledWith("/dashboard/vendas", false);
    view.rerender(<CookieConsentRouteTracker {...enabled} isUserSession />);
    expect(mocks.recording).toHaveBeenLastCalledWith("/dashboard/vendas", true);
    view.rerender(<CookieConsentRouteTracker {...enabled} />);
    expect(mocks.recording).toHaveBeenLastCalledWith("/dashboard/vendas", false);
  });

  it("respeita cada preferência em navegações seguintes", () => {
    const view = render(<CookieConsentRouteTracker {...enabled} ready={false} />);
    expect(mocks.recording).not.toHaveBeenCalled();
    view.rerender(<CookieConsentRouteTracker {...enabled} analyticsTrackingAllowed={false} googleAnalyticsAllowed={false} />);
    mocks.pathname = "/register";
    view.rerender(<CookieConsentRouteTracker {...enabled} analyticsTrackingAllowed={false} googleAnalyticsAllowed={false} />);
    expect(mocks.meta).toHaveBeenCalledTimes(1);
    expect(mocks.google).not.toHaveBeenCalled();
    expect(mocks.pageview).not.toHaveBeenCalled();
    expect(mocks.recording).not.toHaveBeenCalled();
  });

  it("registra conexão OAuth uma vez quando analytics está ativo", () => {
    window.history.replaceState({}, "", "/dashboard/setup-tax?connected=1&marketplace=mercadolivre");
    mocks.pathname = "/dashboard/setup-tax";
    const view = render(<CookieConsentRouteTracker {...enabled} />);
    expect(mocks.event).toHaveBeenCalledWith("marketplace_connect_completed", {
      marketplace: "mercadolivre",
      requires_tax_setup: true,
    });
    view.rerender(<CookieConsentRouteTracker {...enabled} marketingTrackingAllowed={false} />);
    expect(mocks.event).toHaveBeenCalledTimes(1);
  });
});

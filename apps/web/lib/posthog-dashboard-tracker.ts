import { POSTHOG_WEB_EVENTS } from "./posthog-events";
import { captureEvent } from "./posthog-client";

type RouteRule = {
  test: (pathname: string) => boolean;
  event: (typeof POSTHOG_WEB_EVENTS)[keyof typeof POSTHOG_WEB_EVENTS];
};

const ROUTE_RULES: RouteRule[] = [
  {
    test: (pathname) => pathname === "/dashboard",
    event: POSTHOG_WEB_EVENTS.dashboardHomeViewed,
  },
  {
    test: (pathname) =>
      pathname === "/dashboard/gestao/promocoes/nova",
    event: POSTHOG_WEB_EVENTS.promotionComposerOpened,
  },
  {
    test: (pathname) =>
      /^\/dashboard\/gestao\/promocoes\/[^/]+$/.test(pathname) &&
      pathname !== "/dashboard/gestao/promocoes/nova",
    event: POSTHOG_WEB_EVENTS.promotionDetailViewed,
  },
  {
    test: (pathname) => pathname.startsWith("/dashboard/gestao/promocoes"),
    event: POSTHOG_WEB_EVENTS.promotionsModuleViewed,
  },
  {
    test: (pathname) => pathname.startsWith("/dashboard/ads"),
    event: POSTHOG_WEB_EVENTS.adsModuleViewed,
  },
  {
    test: (pathname) => pathname.startsWith("/dashboard/marketplaces"),
    event: POSTHOG_WEB_EVENTS.marketplacesModuleViewed,
  },
  {
    test: (pathname) => pathname.startsWith("/dashboard/vendas"),
    event: POSTHOG_WEB_EVENTS.salesModuleViewed,
  },
  {
    test: (pathname) => pathname.startsWith("/dashboard/products"),
    event: POSTHOG_WEB_EVENTS.productsModuleViewed,
  },
  {
    test: (pathname) =>
      pathname.startsWith("/dashboard/publicidade/posicionamento"),
    event: POSTHOG_WEB_EVENTS.positioningModuleViewed,
  },
  {
    test: (pathname) => pathname.startsWith("/dashboard/financeiro"),
    event: POSTHOG_WEB_EVENTS.financialModuleViewed,
  },
];

export function trackDashboardRoute(pathname: string): void {
  if (!pathname.startsWith("/dashboard")) return;
  const rule = ROUTE_RULES.find((entry) => entry.test(pathname));
  if (!rule) return;
  captureEvent(rule.event, { pathname });
}

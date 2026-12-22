"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { capturePosthogPageview, capturePosthogEvent } from "@/lib/analytics-vendors";
import { syncPosthogSessionRecording } from "@/lib/posthog-client";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import { trackDashboardRoute } from "@/lib/posthog-dashboard-tracker";
import {
  googleTagManagerPageView,
} from "@/lib/google-tag-manager";
import { metaPixelPageView } from "@/lib/meta-pixel";

interface Props {
  analyticsTrackingAllowed: boolean;
  isUserSession: boolean;
  googleAnalyticsAllowed: boolean;
  marketingTrackingAllowed: boolean;
  ready: boolean;
}

export function CookieConsentRouteTracker({
  analyticsTrackingAllowed,
  isUserSession,
  googleAnalyticsAllowed,
  marketingTrackingAllowed,
  ready,
}: Props) {
  const pathname = usePathname();
  const lastPath = useRef<string | null>(null);
  const oauthTracked = useRef(false);

  useEffect(() => {
    if (!ready || !analyticsTrackingAllowed) return;
    void syncPosthogSessionRecording(pathname, isUserSession);
  }, [ready, analyticsTrackingAllowed, isUserSession, pathname]);

  useEffect(() => {
    if (!ready || !analyticsTrackingAllowed || oauthTracked.current) return;

    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    if (connected !== "true" && connected !== "1") return;

    oauthTracked.current = true;
    capturePosthogEvent(POSTHOG_WEB_EVENTS.marketplaceConnectCompleted, {
      marketplace: params.get("marketplace") ?? "unknown",
      requires_tax_setup:
        pathname.includes("setup-tax") || Boolean(params.get("setupTax")),
    });
  }, [ready, analyticsTrackingAllowed, pathname]);

  useEffect(() => {
    if (!ready) return;
    if (lastPath.current === null) {
      lastPath.current = pathname;
      return;
    }
    if (lastPath.current === pathname) {
      return;
    }
    lastPath.current = pathname;
    if (marketingTrackingAllowed) {
      metaPixelPageView();
    }
    if (googleAnalyticsAllowed) {
      googleTagManagerPageView(`${pathname}${window.location.search}`);
    }
    if (analyticsTrackingAllowed) {
      const query = window.location.search.replace(/^\?/, "");
      const path = query ? `${pathname}?${query}` : pathname;
      capturePosthogPageview(path);
      trackDashboardRoute(pathname);
    }
  }, [pathname, ready, analyticsTrackingAllowed, googleAnalyticsAllowed, marketingTrackingAllowed]);

  return null;
}

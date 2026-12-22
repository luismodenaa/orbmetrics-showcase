"use client";

import { useEffect, useRef } from "react";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";

export function LandingAnalytics() {
  const viewedRef = useRef(false);

  useEffect(() => {
    if (viewedRef.current) return;
    viewedRef.current = true;
    capturePosthogEvent(POSTHOG_WEB_EVENTS.landingPageViewed, {
      page: "home",
    });
  }, []);

  return null;
}

"use client";

import { useEffect } from "react";

interface UseShopeeAdsStatusPollingOptions {
  enabled: boolean;
  onRefresh: () => void;
  intervalMs?: number;
}

export function useShopeeAdsStatusPolling({
  enabled,
  onRefresh,
  intervalMs = 10_000,
}: UseShopeeAdsStatusPollingOptions): void {
  useEffect(() => {
    if (!enabled) return;

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") onRefresh();
    };
    const intervalId = window.setInterval(refreshWhenVisible, intervalMs);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [enabled, intervalMs, onRefresh]);
}

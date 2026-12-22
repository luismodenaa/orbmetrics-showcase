"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Notification } from "@/lib/types/notification";
import type { PromotionMutationListResponse } from "@/lib/types/promotions";

interface PromotionMutationScope {
  companyId?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
}

const ACTIVE_POLL_INTERVAL_MS = 4_000;
const IDLE_POLL_INTERVAL_MS = 30_000;

export function usePromotionMutations(scope: PromotionMutationScope) {
  const [data, setData] = useState<PromotionMutationListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshError, setRefreshError] = useState(false);
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(
    async (options: { initial?: boolean } = {}) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      if (options.initial) setLoading(true);

      const params = new URLSearchParams();
      if (scope.companyId) params.set("companyId", scope.companyId);
      if (scope.marketplace) params.set("marketplace", scope.marketplace);
      if (scope.marketplaceAccountId) {
        params.set("marketplaceAccountId", scope.marketplaceAccountId);
      }

      try {
        const response = await fetch(
          `/api/promotions/mutations?${params.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error("Falha ao atualizar processamentos");
        const next = (await response.json()) as PromotionMutationListResponse;
        setData(next);
        setRefreshError(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        setRefreshError(true);
      } finally {
        if (requestRef.current === controller) {
          setLoading(false);
          requestRef.current = null;
        }
      }
    },
    [scope.companyId, scope.marketplace, scope.marketplaceAccountId],
  );

  useEffect(() => {
    setData(null);
    setRefreshError(false);
    void load({ initial: true });
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [load]);

  useEffect(() => {
    const delay = data?.active.length
      ? ACTIVE_POLL_INTERVAL_MS
      : IDLE_POLL_INTERVAL_MS;
    let cancelled = false;
    let timeout: number | undefined;

    function scheduleNextRefresh() {
      timeout = window.setTimeout(async () => {
        if (document.visibilityState === "visible") await load();
        if (!cancelled) scheduleNextRefresh();
      }, delay);
    }

    scheduleNextRefresh();
    return () => {
      cancelled = true;
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [data, load]);

  useEffect(() => {
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") void load();
    }

    function handleNotification(event: Event) {
      const notification = (event as CustomEvent<Notification>).detail;
      if (notification?.type.startsWith("PROMOTION_PROCESSING_")) void load();
    }

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("orbmetrics:notification", handleNotification);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("orbmetrics:notification", handleNotification);
    };
  }, [load]);

  return {
    active: data?.active ?? [],
    recent: data?.recent ?? [],
    loading,
    refreshError,
    refresh: load,
  };
}

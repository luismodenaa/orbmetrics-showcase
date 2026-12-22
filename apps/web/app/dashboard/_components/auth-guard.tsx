"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  SUBSCRIPTION_MANAGEMENT_PATH,
  SubscriptionRedirectCoordinator,
} from "@/lib/subscription-access-navigation";
import { unsubscribeBrowserPushLocally } from "@/lib/web-push-client";

const subscriptionRedirectCoordinator = new SubscriptionRedirectCoordinator();
type RefreshOutcome = "refreshed" | "invalid" | "transient";

/**
 * Intercepta globalmente respostas de autenticação e assinatura de fetch()
 * client-side, evitando repetir uma navegação que já está em andamento.
 */
export function AuthGuard() {
  const router = useRouter();

  useEffect(() => {
    const originalFetch = window.fetch;
    let redirecting = false;
    let refreshInFlight: Promise<RefreshOutcome> | null = null;

    const refreshSession = () => {
      if (!refreshInFlight) {
        refreshInFlight = originalFetch("/api/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        })
          .then((response): RefreshOutcome => {
            if (response.ok) return "refreshed";
            return response.status === 401 ? "invalid" : "transient";
          })
          .catch((): RefreshOutcome => "transient")
          .finally(() => {
            refreshInFlight = null;
          });
      }
      return refreshInFlight;
    };

    subscriptionRedirectCoordinator.settle(window.location.pathname);

    window.fetch = async (...args) => {
      if (isLogoutRequest(args[0], args[1])) {
        await unsubscribeBrowserPushLocally().catch(() => undefined);
      }
      const retryInput = args[0] instanceof Request ? args[0].clone() : args[0];
      const response = await originalFetch(...args);

      if (
        response.status === 401 &&
        !redirecting &&
        !isAuthLifecycleRequest(args[0])
      ) {
        const refreshOutcome = await refreshSession();
        if (refreshOutcome === "refreshed") {
          return originalFetch(retryInput, args[1]);
        }
        if (refreshOutcome === "transient") {
          return response;
        }
      }

      if (response.status === 401 && !redirecting) {
        redirecting = true;
        window.fetch = originalFetch; // restaura antes de navegar
        void originalFetch("/api/auth/logout", { method: "POST" }).finally(() => {
          router.replace("/login");
        });
      } else if (
        !redirecting &&
        subscriptionRedirectCoordinator.claim(
          response.status,
          window.location.pathname,
        )
      ) {
        redirecting = true;
        window.fetch = originalFetch;
        window.location.replace(SUBSCRIPTION_MANAGEMENT_PATH);
      }

      return response;
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, [router]);

  return null;
}

function isAuthLifecycleRequest(input: RequestInfo | URL): boolean {
  const url =
    typeof input === "string" || input instanceof URL ? String(input) : input.url;
  try {
    const pathname = new URL(url, window.location.origin).pathname;
    return pathname === "/api/auth/refresh" || pathname === "/api/auth/logout";
  } catch {
    return false;
  }
}

function isLogoutRequest(
  input: RequestInfo | URL,
  init?: RequestInit,
): boolean {
  const url =
    typeof input === "string" || input instanceof URL ? String(input) : input.url;
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET"))
    .toUpperCase();
  try {
    return (
      method === "POST" &&
      new URL(url, window.location.origin).pathname === "/api/auth/logout"
    );
  } catch {
    return false;
  }
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ShieldAlert, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuthStore, type AuthUser } from "@/store/auth.store";
import {
  getFirstAccessibleDashboardPath,
  getBillingRouteAccess,
  getDashboardRouteAccess,
  userCanAccessRoute,
} from "@/lib/permissions";
import { PlanAccessRequired } from "./plan-access-required";
import { OrderQuotaPreparing } from "./order-quota-preparing";
import { isQuotaExceeded, isQuotaPreparing } from "@/lib/billing-access";
import {
  isBillingRecoveryPath,
  shouldRedirectToSubscription,
  SUBSCRIPTION_MANAGEMENT_PATH,
} from "@/lib/subscription-access-navigation";

export function DashboardRouteGuard({
  children,
  initialUser,
}: {
  children: React.ReactNode;
  initialUser?: AuthUser | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const clearUser = useAuthStore((state) => state.clearUser);
  const effectiveUser = initialUser ?? user ?? null;
  const [loading, setLoading] = useState(!effectiveUser);
  const pendingSubscriptionPath = useRef<string | null>(null);
  // Sem direito de acesso ou com a cota de pedidos excedida: a Assinatura explica e orienta (rotas de recuperação
  // nunca redirecionam, então não há laço). Medição ainda não pronta não redireciona: é um aviso transitório.
  const subscriptionRedirect =
    (effectiveUser?.subscription?.allowed === false ||
      isQuotaExceeded(effectiveUser?.subscription)) &&
    shouldRedirectToSubscription(402, pathname);
  const quotaPreparing =
    isQuotaPreparing(effectiveUser?.subscription) && !isBillingRecoveryPath(pathname);

  useEffect(() => {
    if (initialUser && user !== initialUser) {
      setUser(initialUser);
    }
  }, [initialUser, setUser, user]);

  useEffect(() => {
    if (effectiveUser) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    fetch("/api/users/me", { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          await fetch("/api/auth/logout", { method: "POST" });
          clearUser();
          router.replace("/login");
          return null;
        }
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (!data || cancelled) return;
        setUser({
          id: data.id,
          name: data.name,
          email: data.email,
          phoneNumber: data.phoneNumber ?? null,
          timezone: data.timezone,
          isMember: data.isMember ?? false,
          ownerId: data.ownerId ?? null,
          permissions: data.permissions ?? null,
          ownerName: data.ownerName ?? null,
          authPurpose: data.authPurpose,
          subscription: data.subscription ?? null,
        });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clearUser, effectiveUser, router, setUser]);

  const requirement = useMemo(
    () => getDashboardRouteAccess(pathname),
    [pathname],
  );
  const canAccess = userCanAccessRoute(effectiveUser, requirement);
  const billingAccess = getBillingRouteAccess(effectiveUser, requirement);
  const fallbackPath = useMemo(
    () => getFirstAccessibleDashboardPath(effectiveUser),
    [effectiveUser],
  );

  useEffect(() => {
    if (subscriptionRedirect) {
      if (pendingSubscriptionPath.current !== pathname) {
        pendingSubscriptionPath.current = pathname;
        router.replace(SUBSCRIPTION_MANAGEMENT_PATH);
      }
      return;
    }
    pendingSubscriptionPath.current = null;
    if (!loading && !canAccess && fallbackPath && fallbackPath !== pathname) {
      router.replace(fallbackPath);
    }
  }, [canAccess, fallbackPath, loading, pathname, router, subscriptionRedirect]);

  if (loading || subscriptionRedirect) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {subscriptionRedirect ? "Redirecionando..." : "Carregando acesso..."}
      </div>
    );
  }

  if (quotaPreparing) {
    return <OrderQuotaPreparing onRetry={() => router.refresh()} />;
  }

  if (!canAccess) {
    if (fallbackPath && fallbackPath !== pathname) {
      return (
        <div className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Redirecionando...
        </div>
      );
    }

    return (
      <div className="flex min-h-[55vh] items-center justify-center">
        <div className="max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold text-foreground">
            Acesso negado
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Sua função não permite acessar esta tela. Fale com o dono da conta
            para ajustar suas permissões.
          </p>
          <Button
            type="button"
            variant="outline"
            className="mt-5"
            onClick={() => router.replace("/dashboard")}
          >
            Voltar ao dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (
    !billingAccess.allowed &&
    billingAccess.feature &&
    billingAccess.requiredPlan
  ) {
    return (
      <PlanAccessRequired
        feature={billingAccess.feature}
        requiredPlan={billingAccess.requiredPlan}
      />
    );
  }

  return <>{children}</>;
}

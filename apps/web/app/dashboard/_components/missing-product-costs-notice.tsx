"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { userHasScreenPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";
import type { DashboardMissingProductCostsNotice } from "@/lib/types/dashboard";

const DISMISS_MS = 14 * 24 * 60 * 60 * 1000;

function buildNoticeCopy(count: number, soldQty: number) {
  const products =
    count === 1
      ? "1 produto ativo vendido no período ainda não tem custo cadastrado"
      : `${count.toLocaleString("pt-BR")} produtos ativos vendidos no período ainda não têm custo cadastrado`;

  const units =
    soldQty === 1
      ? "1 unidade no total"
      : `${soldQty.toLocaleString("pt-BR")} unidades no total`;

  return {
    title: "Custos pendentes afetam lucro e margem",
    description: `${products} (${units}). Informe o custo para exibir a rentabilidade com precisão.`,
  };
}

interface MissingProductCostsNoticeProps {
  notice: DashboardMissingProductCostsNotice | null;
  href: string;
  scopeKey: string;
}

export function MissingProductCostsNotice({
  notice,
  href,
  scopeKey,
}: MissingProductCostsNoticeProps) {
  const user = useAuthStore((state) => state.user);
  const [visible, setVisible] = useState(false);

  const userId = user?.ownerId ?? user?.id ?? null;
  const storageKey = useMemo(
    () =>
      userId
        ? `orbmetrics:missing-costs-notice:v1:${userId}:${scopeKey}`
        : null,
    [scopeKey, userId],
  );
  const canReadProducts = userHasScreenPermission(
    user,
    "products.catalog",
    "read",
  );

  useEffect(() => {
    if (!notice || notice.count <= 0 || !storageKey || !canReadProducts) {
      setVisible(false);
      return;
    }

    const dismissedAt = Number(window.localStorage.getItem(storageKey));
    const isDismissed =
      Number.isFinite(dismissedAt) && Date.now() - dismissedAt < DISMISS_MS;

    setVisible(!isDismissed);
  }, [canReadProducts, notice, storageKey]);

  if (!notice || notice.count <= 0 || !visible) return null;

  function dismiss() {
    if (storageKey) {
      window.localStorage.setItem(storageKey, String(Date.now()));
    }
    setVisible(false);
  }

  const { title, description } = buildNoticeCopy(notice.count, notice.soldQty);

  return (
    <div
      className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3.5"
      role="status"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500/10">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{title}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {description}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 max-md:pl-10">
          <Link
            href={href}
            className={cn(
              buttonVariants({ size: "sm" }),
              "h-8 shrink-0 rounded-lg px-3 text-xs",
            )}
          >
            Cadastrar custos
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <button
            type="button"
            onClick={dismiss}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-amber-500/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <X className="h-3.5 w-3.5" />
            Dispensar
          </button>
        </div>
      </div>
    </div>
  );
}

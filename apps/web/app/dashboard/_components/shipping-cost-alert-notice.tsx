"use client";

import Link from "next/link";
import { ArrowRight, TrendingUp } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { userHasScreenPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";
import type { DashboardShippingCostAlert } from "@/lib/types/dashboard";

interface ShippingCostAlertNoticeProps {
  alert: DashboardShippingCostAlert | null;
  href: string;
}

function formatCurrency(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(cents / 100);
}

export function ShippingCostAlertNotice({
  alert,
  href,
}: ShippingCostAlertNoticeProps) {
  const user = useAuthStore((state) => state.user);
  const canRead = userHasScreenPermission(
    user,
    "management.freightMonitoring",
    "read",
  );
  if (!alert || alert.count <= 0 || !canRead) return null;

  const subject =
    alert.count === 1
      ? "1 anúncio teve aumento confirmado no frete"
      : `${alert.count.toLocaleString("pt-BR")} anúncios tiveram aumento confirmado no frete`;
  const impact =
    alert.estimatedMonthlyImpactCents > 0
      ? ` Impacto mensal estimado: ${formatCurrency(alert.estimatedMonthlyImpactCents)}.`
      : "";

  return (
    <div
      className="rounded-xl border border-orange-500/20 bg-orange-500/5 px-4 py-3.5"
      role="status"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-500/10">
            <TrendingUp className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">
              Alterações de frete pedem atenção
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {subject} no período selecionado.{impact} Revise as evidências
              antes de ajustar preço ou embalagem.
            </p>
          </div>
        </div>

        <Link
          href={href}
          className={cn(
            buttonVariants({ size: "sm" }),
            "h-8 shrink-0 self-end rounded-lg px-3 text-xs md:self-auto",
          )}
        >
          Revisar alterações
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { ArrowRight, LockKeyhole, Package, Tag, Truck, Users } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "../_components/page-header";
import {
  getBillingRouteAccess,
  userCanAccessRoute,
  type RouteAccessRequirement,
} from "@/lib/permissions";
import { useAuthStore } from "@/store/auth.store";
import { cn } from "@/lib/utils";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { BILLING_PLAN_LABELS } from "@/lib/billing-plans";

const GESTAO_SECTIONS = [
  {
    icon: Package,
    title: "Produtos",
    description:
      "Visualize e gerencie seus anúncios ativos em todos os marketplaces.",
    href: "/dashboard/products",
    access: {
      anyOf: [{ screen: "products.catalog", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    } satisfies RouteAccessRequirement,
  },
  {
    icon: Tag,
    title: "Promoções",
    description:
      "Acompanhe promoções e campanhas comerciais por conta conectada.",
    href: "/dashboard/gestao/promocoes",
    access: {
      anyOf: [{ screen: "management.promotions", access: "read" }],
      billingFeature: BILLING_FEATURES.PROMOTIONS_CAMPAIGNS,
    } satisfies RouteAccessRequirement,
  },
  {
    icon: Truck,
    title: "Monitoramento de frete",
    description:
      "Identifique mudanças no custo real de frete dos seus anúncios.",
    href: "/dashboard/gestao/fretes",
    access: {
      anyOf: [{ screen: "management.freightMonitoring", access: "read" }],
      billingFeature: BILLING_FEATURES.FREIGHT_MANAGEMENT,
    } satisfies RouteAccessRequirement,
  },
  {
    icon: Users,
    title: "Equipe",
    description: "Cadastre, edite e gerencie a equipe da sua operação.",
    href: "/dashboard/equipe",
    access: { ownerOnly: true } satisfies RouteAccessRequirement,
  },
];

export default function GestaoPage() {
  const user = useAuthStore((state) => state.user);
  const sections = GESTAO_SECTIONS.filter((section) =>
    userCanAccessRoute(user, section.access),
  ).map((section) => ({
    ...section,
    billingAccess: getBillingRouteAccess(user, section.access),
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gestão"
        description="Produtos, equipe e rotinas da operação."
      />

      <div className="max-w-3xl divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {sections.map(({ icon: Icon, title, description, href, billingAccess }) => {
          const locked =
            !billingAccess.allowed && Boolean(billingAccess.requiredPlan);
          return (
            <div
              key={title}
              className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Icon className="size-4.5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-foreground">
                    {title}
                  </h2>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {description}
                  </p>
                </div>
              </div>

              <Link
                href={href}
                aria-label={
                  locked && billingAccess.requiredPlan
                    ? `${title}. Disponível no plano ${BILLING_PLAN_LABELS[billingAccess.requiredPlan]}`
                    : `Acessar ${title}`
                }
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "min-h-11 shrink-0",
                )}
              >
                {locked && billingAccess.requiredPlan ? (
                  <>
                    <LockKeyhole className="size-4" aria-hidden="true" />
                    Plano {BILLING_PLAN_LABELS[billingAccess.requiredPlan]}
                  </>
                ) : (
                  <>
                    Acessar
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </>
                )}
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}

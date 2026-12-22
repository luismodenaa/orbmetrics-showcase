import Link from "next/link";
import { LockKeyhole } from "lucide-react";
import type {
  BillingFeature,
  BillingPlanCode,
} from "@orbmetrics/core/billing/billing-features";
import { buttonVariants } from "@/components/ui/button";
import {
  BILLING_FEATURE_LABELS,
  BILLING_PLAN_LABELS,
} from "@/lib/billing-plans";
import { cn } from "@/lib/utils";

export function PlanAccessRequired({
  feature,
  requiredPlan,
}: {
  feature: BillingFeature;
  requiredPlan: BillingPlanCode;
}) {
  const planLabel = BILLING_PLAN_LABELS[requiredPlan];

  return (
    <section className="flex min-h-[55vh] items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center">
        <div className="mx-auto flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <LockKeyhole className="size-5" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-lg font-semibold text-foreground">
          Disponível no plano {planLabel}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {BILLING_FEATURE_LABELS[feature]} faz parte do plano {planLabel}. Você
          pode comparar os planos antes de alterar sua assinatura.
        </p>
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <Link
            href="/dashboard/subscription"
            className={cn(buttonVariants({ size: "lg" }), "min-h-11")}
          >
            Ver planos
          </Link>
          <Link
            href="/dashboard"
            className={cn(
              buttonVariants({ variant: "outline", size: "lg" }),
              "min-h-11",
            )}
          >
            Voltar ao dashboard
          </Link>
        </div>
      </div>
    </section>
  );
}

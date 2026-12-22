"use client";

import { useState } from "react";
import { Check, Clock3 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BillingIntervalToggle } from "@/components/billing/billing-interval-toggle";
import { cn } from "@/lib/utils";
import { useCookieConsent } from "@/components/cookie-consent/cookie-consent-context";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import { PLAN_OFFER_ORDER, getPlanOffer, planOfferLines } from "@/lib/plan-offer";
import {
  BILLING_PLAN_CATALOG,
  billingIntervalPriceSuffix,
  billingIntervalTrackingValue,
  billingPrice,
  formatBillingPrice,
  type BillingInterval,
} from "@/lib/billing-plans";

export const PRICING_CLIENT_PLANS = pricingClientPlans(true);

function pricingClientPlans(plansV2Available: boolean) {
  return PLAN_OFFER_ORDER.map((plan) => {
    const offer = getPlanOffer(plan, !plansV2Available);
    return {
      value: plan,
      name: offer.name,
      desc: offer.description,
      cta: offer.cta,
      href: "/register",
      featured: plan === "PRO",
      features: planOfferLines(offer, plansV2Available || plan === "FREE"),
    };
  });
}

export function PricingPlansClient({ plansV2Available }: { plansV2Available: boolean }) {
  const { navigatePricingWithMarketing } = useCookieConsent();
  const [billingInterval, setBillingInterval] =
    useState<BillingInterval>("MONTHLY");

  return (
    <>
      <section className="border-b border-white/[0.07]">
        <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:px-6 sm:py-24">
          <p className="mb-5 text-xs font-semibold uppercase tracking-[0.2em] text-violet-200/65">
            Planos e Preços
          </p>
          <h1 className="text-balance text-4xl font-semibold tracking-[-0.05em] text-white sm:text-6xl sm:leading-[1.02]">
            Planos pensados para sellers em fases diferentes de crescimento.
          </h1>
          <p className="mx-auto mb-8 mt-6 max-w-2xl text-base leading-7 text-white/52 sm:text-lg">
            {plansV2Available
              ? "Comece no Free e escolha um plano pago quando sua operação precisar de um limite maior de pedidos."
              : "Compare os recursos e escolha um plano para sua operação."}
          </p>
          <p className="text-sm font-medium text-white/72">
            Planos pagos com renovação mensal ou anual
          </p>
          <BillingIntervalToggle
            value={billingInterval}
            onChange={setBillingInterval}
            className="mt-6"
          />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {pricingClientPlans(plansV2Available).map((plan) => {
            const paidPlan = plan.value === "FREE" ? null : plan.value;
            const free = paidPlan === null;
            const freeComingSoon = free && !plansV2Available;
            const planCatalog = paidPlan ? BILLING_PLAN_CATALOG[paidPlan] : null;
            const valueBrl = paidPlan ? billingPrice(paidPlan, billingInterval) : 0;
            return (
              <div
                key={plan.name}
                className={cn(
                  "relative flex flex-col rounded-2xl border bg-white/[0.025] p-6 transition-colors sm:p-7",
                  plan.featured
                    ? "border-violet-300/30 bg-violet-300/[0.055] shadow-[0_28px_80px_-45px_rgba(139,92,246,.9)] ring-1 ring-violet-300/10"
                    : "border-white/[0.09] hover:border-white/[0.16]",
                )}
              >
                {plan.featured ? (
                  <Badge className="absolute -top-3 left-1/2 -translate-x-1/2 bg-white px-3 text-xs text-[#08080a]">
                    Mais escolhido
                  </Badge>
                ) : null}
                <h2
                  className={cn(
                    "mb-3 text-sm font-semibold tracking-[0.16em] uppercase",
                    plan.featured ? "text-violet-200" : "text-white/38",
                  )}
                >
                  {plan.name}
                </h2>
                <div className="mb-1">
                  <div className="flex flex-wrap items-baseline gap-x-1">
                    <span className="text-4xl font-semibold tracking-[-0.04em] text-white">
                      R$ {formatBillingPrice(valueBrl)}
                    </span>
                    <span className="text-sm text-white/38">
                      {free ? "sem cobrança" : billingIntervalPriceSuffix(billingInterval)}
                    </span>
                  </div>
                </div>
                {free ? (
                  <p className="mb-3 text-xs leading-5 text-muted-foreground">
                    {freeComingSoon ? "Plano gratuito em breve" : "Disponível para contas novas e existentes"}
                  </p>
                ) : null}
                {planCatalog && billingInterval === "ANNUAL" ? (
                  <p className="mb-3 text-xs font-medium text-emerald-300">
                    Economize {planCatalog.annualSavingsPercent}% · equivalente a R${" "}
                    {formatBillingPrice(valueBrl / 12)}/mês
                  </p>
                ) : null}
                <p className="mb-6 text-sm leading-6 text-white/48">
                  {plan.desc}
                </p>
                <ul className="mb-8 flex-1 space-y-3">
                  {plan.features.map((feature) => (
                    <li
                      key={feature.label}
                      className="flex items-center gap-2 text-sm"
                    >
                      {feature.comingSoon ? (
                        <Clock3 className="h-4 w-4 shrink-0 text-white/30" aria-hidden />
                      ) : (
                        <Check className="h-4 w-4 shrink-0 text-violet-200" aria-hidden />
                      )}
                      <span
                        className={
                          feature.comingSoon ? "text-white/40" : "text-white/68"
                        }
                      >
                        {feature.label}
                        {feature.comingSoon ? " (em breve)" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
                <Button
                  type="button"
                  disabled={freeComingSoon}
                  className={cn("min-h-12 w-full", plan.featured ? "bg-white text-[#08080a] hover:bg-white/88" : "border-white/[0.11] bg-white/[0.03] text-white hover:bg-white/[0.07]")}
                  variant={plan.featured ? "default" : "outline"}
                  onClick={() => {
                    capturePosthogEvent(POSTHOG_WEB_EVENTS.pricingPlanSelected, {
                      plan: plan.name,
                      billing: billingIntervalTrackingValue(billingInterval),
                      value_brl: valueBrl,
                      source_page: "pricing",
                    });
                    void navigatePricingWithMarketing({
                      href: plan.href,
                      plan: plan.name,
                      billing: billingIntervalTrackingValue(billingInterval),
                      valueBrl,
                    });
                  }}
                >
                  {plan.cta}
                </Button>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

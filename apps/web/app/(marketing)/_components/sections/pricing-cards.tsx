"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BillingIntervalToggle } from "@/components/billing/billing-interval-toggle";
import { useCookieConsent } from "@/components/cookie-consent/cookie-consent-context";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import { landingPricingPlans } from "../../_lib/landing-content";
import { cn } from "@/lib/utils";
import {
  BILLING_PLAN_CATALOG,
  billingIntervalPriceSuffix,
  billingIntervalTrackingValue,
  billingPrice,
  formatBillingPrice,
  type BillingInterval,
} from "@/lib/billing-plans";

export function PricingCards({ plansV2Available }: { plansV2Available: boolean }) {
  const { navigatePricingWithMarketing } = useCookieConsent();
  const sectionRef = useRef<HTMLDivElement>(null);
  const pricingViewedRef = useRef(false);
  const [billingInterval, setBillingInterval] = useState<BillingInterval>("MONTHLY");

  useEffect(() => {
    const node = sectionRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || pricingViewedRef.current) return;
        pricingViewedRef.current = true;
        capturePosthogEvent(POSTHOG_WEB_EVENTS.pricingSectionViewed, {
          location: "landing",
        });
        observer.disconnect();
      },
      { threshold: 0.35 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <section id="pricing" className="scroll-mt-20 border-b border-white/[0.07] py-24 sm:py-32">
      <div ref={sectionRef} className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.04em] text-white sm:text-5xl sm:leading-[1.05]">
            Comece pela leitura que sua operação precisa hoje.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-pretty text-base leading-7 text-white/55 sm:text-lg">
            {plansV2Available
              ? "Crie sua conta no Free sem cartão. Escolha um plano pago quando sua operação precisar."
              : "Os limites de Start e Pro passam a valer com a ativação do Free para assinaturas nos novos termos."}
          </p>
        </div>

        <div className="mt-10 flex justify-center">
          <BillingIntervalToggle
            value={billingInterval}
            onChange={setBillingInterval}
            className="border-white/[0.09] bg-white/[0.035]"
          />
        </div>

        <div className="mt-12 grid overflow-hidden rounded-2xl border border-white/[0.09] bg-white/[0.07] sm:grid-cols-2 lg:grid-cols-4 lg:gap-px">
          {landingPricingPlans(plansV2Available).map((plan) => {
            const paidPlan = plan.value === "FREE" ? null : plan.value;
            const valueBrl = paidPlan ? billingPrice(paidPlan, billingInterval) : 0;
            const planCatalog = paidPlan ? BILLING_PLAN_CATALOG[paidPlan] : null;
            const freeComingSoon = paidPlan === null && !plansV2Available;

            return (
              <article
                key={plan.name}
                className={cn(
                  "relative flex min-h-full flex-col border-b border-white/[0.08] bg-[#0a0a0d] p-6 last:border-b-0 sm:p-8 lg:border-b-0",
                  plan.featured && "bg-[#0d0c12]",
                )}
              >
                {plan.featured ? (
                  <span className="absolute inset-x-0 top-0 h-0.5 bg-violet-300" aria-hidden />
                ) : null}
                <div className="flex min-h-7 items-center justify-between gap-4">
                  <h3 className="text-xl font-semibold tracking-[-0.025em] text-white">{plan.name}</h3>
                  {plan.featured ? <span className="text-xs font-medium text-violet-200">Mais escolhido</span> : null}
                </div>

                <div className="mt-6 flex items-end gap-2">
                  <span className="text-4xl font-semibold tabular-nums tracking-[-0.045em] text-white">
                    R$ {formatBillingPrice(valueBrl)}
                  </span>
                  <span className="pb-1 text-xs text-white/36">
                    {paidPlan ? billingIntervalPriceSuffix(billingInterval) : "sem cobrança"}
                  </span>
                </div>

                {!planCatalog ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {freeComingSoon ? "Plano gratuito em breve" : "Disponível para contas novas e existentes"}
                  </p>
                ) : billingInterval === "ANNUAL" ? (
                  <p className="mt-2 text-xs font-medium text-emerald-300/80">
                    Equivale a R$ {formatBillingPrice(valueBrl / 12)}/mês, economia de {planCatalog.annualSavingsPercent}%
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-white/30">Renovação a cada 30 dias</p>
                )}

                <p className="mt-6 min-h-20 text-sm leading-6 text-white/48">{plan.description}</p>

                <ul className="mt-6 flex-1 space-y-3 border-t border-white/[0.07] pt-6">
                  {plan.features.map((feature) => (
                    <li
                      key={feature.label}
                      className={cn(
                        "flex items-start gap-3 text-sm leading-5",
                        feature.comingSoon ? "text-white/36" : "text-white/52",
                      )}
                    >
                      {feature.comingSoon ? (
                        <Clock3 className="mt-0.5 size-4 shrink-0 text-white/30" aria-hidden />
                      ) : (
                        <Check className="mt-0.5 size-4 shrink-0 text-violet-200" aria-hidden />
                      )}
                      <span>
                        {feature.label}
                        {feature.comingSoon ? " (em breve)" : ""}
                      </span>
                    </li>
                  ))}
                </ul>

                <Button
                  type="button"
                  disabled={freeComingSoon}
                  className={cn(
                    "mt-8 h-12 w-full rounded-lg border text-sm font-semibold",
                    plan.featured
                      ? "border-white bg-white text-[#08080a] hover:bg-white/88"
                      : "border-white/12 bg-transparent text-white hover:bg-white/[0.06]",
                  )}
                  onClick={() => {
                    capturePosthogEvent(POSTHOG_WEB_EVENTS.pricingPlanSelected, {
                      plan: plan.name,
                      billing: billingIntervalTrackingValue(billingInterval),
                      value_brl: valueBrl,
                      source_page: "landing",
                    });
                    void navigatePricingWithMarketing({
                      href: "/register",
                      plan: plan.name,
                      billing: billingIntervalTrackingValue(billingInterval),
                      valueBrl,
                    });
                  }}
                >
                  {plan.cta}
                  <ArrowRight className="size-4" aria-hidden />
                </Button>
              </article>
            );
          })}
        </div>

        <p className="mt-8 text-center text-sm text-white/40">
          <Link href="/pricing" className="font-medium text-white/72 underline decoration-white/20 underline-offset-4 transition hover:text-white">
            Veja todos os detalhes dos planos
          </Link>
        </p>
      </div>
    </section>
  );
}

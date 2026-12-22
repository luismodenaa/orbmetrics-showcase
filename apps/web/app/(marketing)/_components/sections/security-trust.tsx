import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnimatedSection } from "../ui/animated-section";
import { SectionHeader } from "../ui/section-header";
import {
  SECURITY_FEATURE_CARD,
  SECURITY_PILLARS,
} from "../../_lib/landing-content";

export function SecurityTrust() {
  return (
    <AnimatedSection
      id="seguranca"
      className="border-t border-border/60 bg-background py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeader
          eyebrow="Segurança e privacidade"
          title="Sua operação protegida, do jeito que você espera"
          description="Conectar marketplace exige confiança. O OrbMetrics foi pensado para dar visibilidade à sua operação sem colocar seus dados em risco."
        />

        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-start lg:gap-14">
          <div className="relative overflow-hidden rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
            <div
              className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-primary/8 blur-3xl"
              aria-hidden
            />
            <div className="relative">
              <div
                className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary"
                aria-hidden
              >
                <ShieldCheck className="h-6 w-6 stroke-[1.75]" />
              </div>
              <h3 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {SECURITY_FEATURE_CARD.title}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
                {SECURITY_FEATURE_CARD.description}
              </p>
              <ul className="mt-6 space-y-2.5 text-sm text-muted-foreground">
                {SECURITY_FEATURE_CARD.bullets.map((bullet) => (
                  <li key={bullet} className="flex gap-2">
                    <ShieldCheck
                      className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                      aria-hidden
                    />
                    {bullet}
                  </li>
                ))}
              </ul>
              <Link href="/politica-de-privacidade" className="mt-8 inline-block">
                <Button variant="outline" size="sm">
                  {SECURITY_FEATURE_CARD.ctaLabel}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>

          <ul className="divide-y divide-border rounded-xl border border-border bg-card shadow-sm">
            {SECURITY_PILLARS.map(({ icon: Icon, title, description }) => (
              <li
                key={title}
                className="flex gap-4 px-5 py-5 sm:gap-5 sm:px-6 sm:py-6"
              >
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"
                  aria-hidden
                >
                  <Icon className="h-5 w-5 stroke-[1.75]" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-foreground">{title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {description}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </AnimatedSection>
  );
}

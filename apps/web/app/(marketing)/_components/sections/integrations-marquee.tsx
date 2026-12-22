"use client";

import Image from "next/image";
import { AnimatedSection } from "../ui/animated-section";
import { SectionHeader } from "../ui/section-header";
import { INTEGRATIONS } from "../../_lib/landing-content";
import { cn } from "@/lib/utils";

function MarqueeLogos() {
  const items = [...INTEGRATIONS, ...INTEGRATIONS];

  return (
    <div className="relative overflow-hidden py-2" aria-hidden>
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-linear-to-r from-background to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-linear-to-l from-background to-transparent" />
      <div className="marketing-marquee-track flex w-max gap-10 px-4">
        {items.map((intg, i) => (
          <div
            key={`${intg.name}-${i}`}
            className="flex h-12 w-32 shrink-0 items-center justify-center opacity-80 grayscale transition-all hover:opacity-100 hover:grayscale-0"
          >
            <Image
              src={intg.logo}
              alt=""
              width={120}
              height={40}
              className="h-8 w-auto max-w-[120px] object-contain"
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export function IntegrationsMarquee() {
  return (
    <AnimatedSection
      id="integracoes"
      className="scroll-mt-24 border-t border-border/60 bg-muted/20 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeader
          eyebrow="Integrações"
          title="Mercado Livre e Shopee conectados — novas integrações em breve"
          description="Centralize sua operação em um só lugar. Mercado Livre e Shopee já estão disponíveis; Amazon, Shein e TikTok Shop chegam em sequência."
        />

        <MarqueeLogos />

        <div
          className="mx-auto mt-10 grid max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          role="list"
        >
          {INTEGRATIONS.map((intg) => (
            <div
              key={intg.name}
              role="listitem"
              className={cn(
                "marketing-glass flex min-h-[96px] items-center gap-4 rounded-xl px-5 py-4 text-left transition-colors",
                intg.opacity,
                intg.cardClass,
              )}
            >
              <div
                className={cn(
                  "flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-border/60 p-1",
                  intg.logoClass,
                )}
              >
                <Image
                  src={intg.logo}
                  alt={`Logo ${intg.name}`}
                  width={40}
                  height={40}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{intg.name}</p>
                <p
                  className={cn(
                    "mt-0.5 flex items-center gap-1.5 text-xs",
                    intg.statusClass,
                  )}
                >
                  <span
                    className={cn("h-1.5 w-1.5 shrink-0 rounded-full", intg.dotClass)}
                  />
                  {intg.status}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </AnimatedSection>
  );
}

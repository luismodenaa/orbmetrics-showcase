"use client";

import { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { AnimatedSection } from "../ui/animated-section";
import { ProductMockup } from "../ui/product-mockup";
import { SectionHeader } from "../ui/section-header";
import { LANDING_MODULES } from "../../_lib/landing-content";

export function FeatureShowcase() {
  const [activeIndex, setActiveIndex] = useState(0);

  return (
    <AnimatedSection
      id="produto"
      className="border-t border-border/60 bg-muted/25 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeader
          eyebrow="Módulos principais"
          title="Tudo o que você precisa para dominar sua operação de marketplace"
          description="O OrbMetrics une operação comercial, rentabilidade, anúncios e leitura estratégica em uma experiência só — com o produto vivo ao seu lado."
        />

        <div
          id="modulos"
          className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start lg:gap-14"
        >
          <div className="order-1 lg:order-2 lg:sticky lg:top-24">
            {LANDING_MODULES[activeIndex]?.screenshot ? (
              <div className="relative min-h-[240px] w-full overflow-hidden rounded-xl border border-border bg-muted/30 shadow-[0_2px_8px_-2px_rgba(0,0,0,0.08),0_16px_48px_-8px_rgba(0,0,0,0.22)] dark:shadow-[0_2px_8px_-2px_rgba(0,0,0,0.35),0_16px_48px_-8px_rgba(0,0,0,0.45)] sm:min-h-[280px]">
                <Image
                  src={LANDING_MODULES[activeIndex].screenshot!.light}
                  alt={LANDING_MODULES[activeIndex].title}
                  width={1600}
                  height={900}
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  className="h-auto w-full dark:hidden"
                />
                <Image
                  src={LANDING_MODULES[activeIndex].screenshot!.dark}
                  alt={LANDING_MODULES[activeIndex].title}
                  width={1600}
                  height={900}
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  className="hidden h-auto w-full dark:block"
                />
              </div>
            ) : (
              <ProductMockup
                variant="compact"
                showMobile={false}
                highlightActive
                className="min-h-[240px] sm:min-h-[280px]"
              />
            )}
            <p className="mt-4 text-center text-sm text-muted-foreground">
              Destaque:{" "}
              <span className="font-medium text-foreground">
                {LANDING_MODULES[activeIndex]?.title}
              </span>
            </p>
          </div>

          <ul className="order-2 space-y-2 lg:order-1" role="list">
            {LANDING_MODULES.map((mod, i) => {
              const Icon = mod.icon;
              const isActive = activeIndex === i;

              return (
                <li key={mod.title}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(i)}
                    onFocus={() => setActiveIndex(i)}
                    className={cn(
                      "grid w-full grid-cols-[auto_auto_1fr] gap-3 rounded-xl border px-4 py-4 text-left transition-all duration-300 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:gap-4",
                      isActive
                        ? "marketing-glass border-primary/35 bg-primary/5"
                        : "border-transparent bg-transparent hover:border-border hover:bg-card/40",
                    )}
                  >
                    <span
                      className={cn(
                        "font-mono text-sm tabular-nums",
                        isActive ? "text-primary" : "text-muted-foreground",
                      )}
                    >
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                        isActive
                          ? "bg-primary/15 text-primary"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <Icon className="h-4 w-4" strokeWidth={2} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-foreground">{mod.title}</h3>
                      <p
                        className={cn(
                          "mt-1 text-sm leading-relaxed transition-colors",
                          isActive ? "text-foreground/80" : "text-muted-foreground",
                        )}
                      >
                        {mod.desc}
                      </p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </AnimatedSection>
  );
}

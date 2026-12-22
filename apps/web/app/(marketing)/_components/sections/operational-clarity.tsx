"use client";

import { Check, X } from "lucide-react";
import { motion } from "framer-motion";
import { AnimatedSection } from "../ui/animated-section";
import { GlassCard } from "../ui/glass-card";
import { ProductMockup } from "../ui/product-mockup";
import { SectionHeader } from "../ui/section-header";
import { BEFORE_AFTER, CLARITY_PILLARS } from "../../_lib/landing-content";
import { staggerContainer, fadeUp, useLandingMotion, viewportOnce } from "../../_lib/motion";

export function OperationalClarity() {
  const { shouldReduce, transition } = useLandingMotion();

  return (
    <AnimatedSection className="bg-muted/35 py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeader
          eyebrow="Clareza operacional"
          title="Sua operação não precisa de mais planilhas. Precisa de clareza."
          description="Quando vendas, anúncios, taxas, frete e custos ficam espalhados, o negócio cresce sem controle. O OrbMetrics reúne tudo em um painel que transforma leitura confusa em decisão prática."
        />

        <div className="grid gap-12 lg:grid-cols-2 lg:items-start lg:gap-16">
          <div className="space-y-6">
            <ProductMockup variant="compact" showMobile={false} />

            <div className="grid gap-4 sm:grid-cols-2">
              <GlassCard className="border-destructive/25 bg-destructive/5 p-5">
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-destructive/15">
                    <X className="h-3.5 w-3.5 text-destructive" strokeWidth={2.5} />
                  </span>
                  <p className="text-sm font-semibold text-foreground">
                    {BEFORE_AFTER.before.title}
                  </p>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {BEFORE_AFTER.before.text}
                </p>
              </GlassCard>

              <GlassCard hover className="border-primary/30 p-5">
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15">
                    <Check className="h-3.5 w-3.5 text-primary" strokeWidth={2.5} />
                  </span>
                  <p className="text-sm font-semibold text-foreground">
                    {BEFORE_AFTER.after.title}
                  </p>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {BEFORE_AFTER.after.text}
                </p>
              </GlassCard>
            </div>
          </div>

          <motion.div
            initial={shouldReduce ? "visible" : "hidden"}
            whileInView="visible"
            viewport={viewportOnce}
            variants={staggerContainer}
            className="space-y-8"
          >
            <p className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase">
              O que muda na prática
            </p>
            <ul className="space-y-8">
              {CLARITY_PILLARS.map((pillar) => (
                <motion.li
                  key={pillar.title}
                  variants={fadeUp}
                  transition={transition}
                  className="flex gap-4"
                >
                  <span className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-background">
                    <Check className="h-3.5 w-3.5 text-primary" strokeWidth={2.5} />
                  </span>
                  <div>
                    <p className="text-lg font-semibold text-foreground">{pillar.title}</p>
                    <p className="mt-2 leading-relaxed text-muted-foreground">
                      {pillar.desc}
                    </p>
                  </div>
                </motion.li>
              ))}
            </ul>
          </motion.div>
        </div>
      </div>
    </AnimatedSection>
  );
}

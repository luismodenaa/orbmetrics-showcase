"use client";

import { Star } from "lucide-react";
import { motion } from "framer-motion";
import { AnimatedSection } from "../ui/animated-section";
import { GlassCard } from "../ui/glass-card";
import { SectionHeader } from "../ui/section-header";
import {
  LANDING_STATS,
  LANDING_TESTIMONIALS,
} from "../../_lib/landing-content";
import {
  staggerContainer,
  fadeUp,
  useLandingMotion,
  viewportOnce,
} from "../../_lib/motion";

export function Testimonials() {
  const { shouldReduce, transition } = useLandingMotion();

  return (
    <AnimatedSection
      id="depoimentos"
      className="border-t border-border/60 bg-muted/20 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeader
          eyebrow="Prova social"
          title="Vendedores que já usam a OrbMetrics no dia a dia"
          description="Quem opera marketplace precisa de margem, Ads e pedidos com clareza — não de mais uma planilha."
        />

        <motion.div
          initial={shouldReduce ? "visible" : "hidden"}
          whileInView="visible"
          viewport={viewportOnce}
          variants={staggerContainer}
          className="mb-12 grid gap-4 sm:mb-14 sm:grid-cols-3"
        >
          {LANDING_STATS.map((stat) => (
            <motion.div key={stat.value} variants={fadeUp} transition={transition}>
              <GlassCard className="h-full p-5 sm:p-6">
                <p className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                  {stat.value}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {stat.label}
                </p>
              </GlassCard>
            </motion.div>
          ))}
        </motion.div>

        <motion.div
          initial={shouldReduce ? "visible" : "hidden"}
          whileInView="visible"
          viewport={viewportOnce}
          variants={staggerContainer}
          className="grid gap-4 md:grid-cols-2 lg:grid-cols-3"
        >
          {LANDING_TESTIMONIALS.map((item) => (
            <motion.div key={item.name} variants={fadeUp} transition={transition}>
              <GlassCard
                hover
                className="flex h-full flex-col p-5 transition-colors hover:border-primary/30 sm:p-6"
              >
                <div className="mb-3 flex items-center gap-0.5" aria-hidden>
                  {Array.from({ length: 5 }).map((_, index) => (
                    <Star
                      key={index}
                      className="h-3.5 w-3.5 fill-amber-400 text-amber-400"
                      strokeWidth={0}
                    />
                  ))}
                </div>
                <p className="flex-1 text-sm leading-relaxed text-foreground/90">
                  “{item.quote}”
                </p>
                <div className="mt-5 flex items-center gap-3 border-t border-border/60 pt-4">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
                    aria-hidden
                  >
                    {item.avatarInitials}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">
                      {item.name}
                    </p>
                    <p className="text-xs text-muted-foreground">{item.role}</p>
                  </div>
                </div>
              </GlassCard>
            </motion.div>
          ))}
        </motion.div>
      </div>
    </AnimatedSection>
  );
}

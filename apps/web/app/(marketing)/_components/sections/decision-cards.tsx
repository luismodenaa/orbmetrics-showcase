"use client";

import { HelpCircle } from "lucide-react";
import { motion } from "framer-motion";
import { AnimatedSection } from "../ui/animated-section";
import { GlassCard } from "../ui/glass-card";
import { SectionHeader } from "../ui/section-header";
import { DECISIONS } from "../../_lib/landing-content";
import { staggerContainer, fadeUp, useLandingMotion, viewportOnce } from "../../_lib/motion";

export function DecisionCards() {
  const { shouldReduce, transition } = useLandingMotion();

  return (
    <AnimatedSection
      id="decisoes"
      className="border-t border-border/60 bg-background py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeader
          eyebrow="Decisões práticas"
          title="Decisões que a OrbMetrics ajuda a tomar"
          description="Perguntas que sellers fazem todo dia — com respostas baseadas em margem real, não só em faturamento."
        />

        <motion.div
          initial={shouldReduce ? "visible" : "hidden"}
          whileInView="visible"
          viewport={viewportOnce}
          variants={staggerContainer}
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {DECISIONS.map((item) => (
            <motion.div key={item.question} variants={fadeUp} transition={transition}>
              <GlassCard
                hover
                className="group h-full p-5 transition-colors hover:border-primary/30 sm:p-6"
              >
                <HelpCircle
                  className="mb-3 h-5 w-5 text-primary/80 transition-colors group-hover:text-primary"
                  strokeWidth={2}
                  aria-hidden
                />
                <p className="text-lg font-semibold leading-snug text-foreground">
                  {item.question}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {item.hint}
                </p>
              </GlassCard>
            </motion.div>
          ))}
        </motion.div>
      </div>
    </AnimatedSection>
  );
}

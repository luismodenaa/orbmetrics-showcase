"use client";

import { motion } from "framer-motion";
import {
  emphasisReveal,
  heroItem,
  sloganStaggerContainer,
  useLandingMotion,
  viewportBanner,
} from "../../_lib/motion";

export function PositioningBanner() {
  const { shouldReduce, emphasisTransition, heroTransition } = useLandingMotion();

  return (
    <motion.section
      initial={shouldReduce ? "visible" : "hidden"}
      whileInView="visible"
      viewport={viewportBanner}
      variants={emphasisReveal}
      transition={emphasisTransition}
      className="relative isolate overflow-hidden bg-primary py-12 sm:py-14"
    >
      <div
        className="marketing-banner-glow pointer-events-none absolute inset-0"
        aria-hidden
      />

      <motion.p
        initial={shouldReduce ? "visible" : "hidden"}
        whileInView="visible"
        viewport={viewportBanner}
        variants={sloganStaggerContainer}
        className="relative z-10 mx-auto max-w-3xl px-6 text-center text-lg leading-relaxed font-semibold text-primary-foreground sm:text-xl lg:text-2xl"
      >
        <motion.span variants={heroItem} transition={heroTransition} className="block">
          Quem controla os dados, controla o mercado —
        </motion.span>
        <motion.span variants={heroItem} transition={heroTransition} className="block">
          o OrbMetrics transforma números em decisões para sellers que precisam de
          clareza, não de mais planilhas.
        </motion.span>
      </motion.p>
    </motion.section>
  );
}

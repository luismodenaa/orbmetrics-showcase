"use client";

import { motion } from "framer-motion";
import { SectionHeader } from "../ui/section-header";
import { PipelineMarginBridge } from "../ui/pipeline-margin-bridge";
import { PROBLEM_PIPELINE } from "../../_lib/landing-content";
import {
  cardReveal,
  fadeUp,
  useLandingMotion,
  viewportOnce,
} from "../../_lib/motion";

export function SellerProblem() {
  const { shouldReduce, transition, cardTransition } = useLandingMotion();

  return (
    <section className="border-t border-border/60 bg-background py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <motion.div
          initial={shouldReduce ? "visible" : "hidden"}
          whileInView="visible"
          viewport={viewportOnce}
          variants={fadeUp}
          transition={transition}
        >
          <SectionHeader
            title="Vender muito não significa lucrar bem."
            description="Quando taxas, frete, CMV e impostos ficam espalhados, o faturamento cresce mas a margem some. A OrbMetrics mostra do faturamento bruto até a margem após Ads — em uma leitura só."
            className="max-w-4xl"
          />
        </motion.div>

        <motion.div
          initial={shouldReduce ? "visible" : "hidden"}
          whileInView="visible"
          viewport={viewportOnce}
          variants={cardReveal}
          transition={{ ...cardTransition, delay: shouldReduce ? 0 : 0.45 }}
        >
          <PipelineMarginBridge steps={PROBLEM_PIPELINE} />
        </motion.div>
      </div>
    </section>
  );
}

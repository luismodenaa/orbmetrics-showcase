"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { fadeUp, useLandingMotion, viewportOnce } from "../../_lib/motion";

type AnimatedSectionProps = {
  id?: string;
  className?: string;
  children: ReactNode;
  delay?: number;
  "aria-labelledby"?: string;
};

export function AnimatedSection({
  className,
  children,
  delay = 0,
  id,
  "aria-labelledby": ariaLabelledby,
}: AnimatedSectionProps) {
  const { shouldReduce, transition } = useLandingMotion();

  return (
    <motion.section
      id={id}
      aria-labelledby={ariaLabelledby}
      initial={shouldReduce ? "visible" : "hidden"}
      whileInView="visible"
      viewport={viewportOnce}
      variants={fadeUp}
      transition={{ ...transition, delay }}
      className={cn(className)}
    >
      {children}
    </motion.section>
  );
}

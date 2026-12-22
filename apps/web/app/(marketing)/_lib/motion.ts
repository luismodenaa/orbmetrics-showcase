"use client";

import { useReducedMotion } from "framer-motion";

export const easeOutExpo = [0.22, 1, 0.36, 1] as [number, number, number, number];

export const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0 },
};

export const fadeIn = {
  hidden: { opacity: 0 },
  visible: { opacity: 1 },
};

export const scaleBlurUp = {
  hidden: { opacity: 0, y: 32, scale: 0.96, filter: "blur(8px)" },
  visible: { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" },
};

export const staggerContainer = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.05,
    },
  },
};

export const heroStaggerContainer = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.12,
      delayChildren: 0.08,
    },
  },
};

export const heroItem = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0 },
};

export const cardReveal = {
  hidden: { opacity: 0, y: 32, scale: 0.96, filter: "blur(8px)" },
  visible: { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" },
};

export const emphasisReveal = {
  hidden: { opacity: 0, y: 28, scale: 0.96, filter: "blur(6px)" },
  visible: { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" },
};

export const sloganStaggerContainer = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.18,
      delayChildren: 0.1,
    },
  },
};

export const viewportOnce = {
  once: true,
  margin: "-80px" as const,
};

export const viewportBanner = {
  once: true,
  margin: "-60px" as const,
};

export function useLandingMotion() {
  const shouldReduce = useReducedMotion() ?? false;

  return {
    shouldReduce,
    transition: shouldReduce
      ? { duration: 0 }
      : { duration: 0.55, ease: easeOutExpo },
    heroTransition: shouldReduce
      ? { duration: 0 }
      : { duration: 0.6, ease: easeOutExpo },
    heroVisualTransition: shouldReduce
      ? { duration: 0 }
      : { duration: 0.85, ease: easeOutExpo, delay: 0.35 },
    cardTransition: shouldReduce
      ? { duration: 0 }
      : { duration: 0.75, ease: easeOutExpo },
    emphasisTransition: shouldReduce
      ? { duration: 0 }
      : { duration: 0.9, ease: easeOutExpo },
    stagger: shouldReduce ? 0 : 0.08,
  };
}

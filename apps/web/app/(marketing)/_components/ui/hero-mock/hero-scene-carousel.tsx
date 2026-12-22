"use client";

import { motion, AnimatePresence } from "framer-motion";
import type { HeroSceneId } from "../../../_lib/hero-demo-data";
import { easeOutExpo, useLandingMotion } from "../../../_lib/motion";
import { HeroMockAdsScene } from "./hero-mock-ads-scene";
import { HeroMockChannelScene } from "./hero-mock-channel-scene";
import { HeroMockDreScene } from "./hero-mock-dre-scene";
import { HeroMockOverviewScene } from "./hero-mock-overview-scene";

type HeroSceneCarouselProps = {
  scene: HeroSceneId;
};

function renderScene(scene: HeroSceneId) {
  switch (scene) {
    case "overview":
      return <HeroMockOverviewScene />;
    case "finance":
      return <HeroMockDreScene />;
    case "ads":
      return <HeroMockAdsScene />;
    case "channels":
      return <HeroMockChannelScene />;
  }
}

export function HeroSceneCarousel({ scene }: HeroSceneCarouselProps) {
  const { shouldReduce } = useLandingMotion();

  return (
    <div className="relative h-full min-h-0 flex-1">
      <AnimatePresence mode="wait">
        <motion.div
          key={scene}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={
            shouldReduce ? { duration: 0 } : { duration: 0.5, ease: easeOutExpo }
          }
          className="absolute inset-0 h-full"
        >
          {renderScene(scene)}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

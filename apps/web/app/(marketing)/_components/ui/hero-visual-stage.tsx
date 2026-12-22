"use client";

import { useState, useEffect, useCallback } from "react";
import { HeroMockShell } from "./hero-mock/hero-mock-shell";
import { HeroSceneCarousel } from "./hero-mock/hero-scene-carousel";
import { HERO_SCENES } from "../../_lib/hero-demo-data";
import { useLandingMotion } from "../../_lib/motion";

const CAROUSEL_INTERVAL = 6000;

export function HeroVisualStage() {
  const { shouldReduce } = useLandingMotion();
  const [current, setCurrent] = useState(0);

  const next = useCallback(() => {
    setCurrent((prev) => (prev + 1) % HERO_SCENES.length);
  }, []);

  useEffect(() => {
    if (shouldReduce) return;
    const id = setInterval(next, CAROUSEL_INTERVAL);
    return () => clearInterval(id);
  }, [next, shouldReduce]);

  const scene = HERO_SCENES[current] ?? HERO_SCENES[0];

  return (
    <div
      className="marketing-hero-island relative overflow-hidden rounded-[1.25rem] p-2.5 sm:p-3"
      aria-label="Prévia do painel OrbMetrics"
    >
      <div className="marketing-hero-island__glow" aria-hidden />

      <div aria-hidden className="relative w-full">
        <HeroMockShell
          sceneLabel={scene.label}
          sceneIndex={current}
          scenes={HERO_SCENES}
          onSceneSelect={setCurrent}
        >
          <HeroSceneCarousel scene={scene.id} />
        </HeroMockShell>
      </div>
    </div>
  );
}

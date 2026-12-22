"use client";

import { useEffect } from "react";
import Lenis from "lenis";

const NAV_OFFSET = -96;

function getHashFromHref(href: string) {
  const hashIndex = href.indexOf("#");
  if (hashIndex === -1) return null;
  const hash = href.slice(hashIndex);
  return hash.length > 1 ? hash : null;
}

export function SmoothScroll() {
  useEffect(() => {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (prefersReduced) return;

    const lenis = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      touchMultiplier: 2,
    });

    const scrollToHash = (hash: string) => {
      const target = document.querySelector(hash);
      if (!(target instanceof HTMLElement)) return;
      lenis.scrollTo(target, { offset: NAV_OFFSET });
    };

    if (window.location.hash) {
      requestAnimationFrame(() => scrollToHash(window.location.hash));
    }

    const onClick = (event: MouseEvent) => {
      const link = (event.target as HTMLElement).closest("a[href*='#']");
      if (!link) return;

      const href = link.getAttribute("href");
      if (!href) return;

      const hash = getHashFromHref(href);
      if (!hash) return;

      const target = document.querySelector(hash);
      if (!(target instanceof HTMLElement)) return;

      event.preventDefault();
      scrollToHash(hash);
      window.history.pushState(null, "", href);
    };

    document.addEventListener("click", onClick);

    function raf(time: number) {
      lenis.raf(time);
      requestAnimationFrame(raf);
    }
    requestAnimationFrame(raf);

    return () => {
      document.removeEventListener("click", onClick);
      lenis.destroy();
    };
  }, []);

  return null;
}

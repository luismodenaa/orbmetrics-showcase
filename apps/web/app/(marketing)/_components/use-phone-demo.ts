"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PHONE_DEMO_CYCLE_MS, PHONE_DEMO_NOTIFICATIONS, phoneDemoSchedule } from "../_lib/phone-store-demo";

const ALL_VISIBLE = PHONE_DEMO_NOTIFICATIONS.length;

interface Controls {
  pause: () => void;
  resume: () => void;
}

/**
 * Sem JavaScript, ou com "reduzir movimento", a demonstração fica parada com todas as notificações visíveis.
 * O ciclo só roda enquanto o iPhone está na tela e a aba está visível, e para ao desmontar.
 * O visitante pode pausar: a pausa congela o estado atual (nada reinicia) e só termina quando ele retomar.
 */
export function usePhoneDemo(ref: { current: Element | null }) {
  const [state, setState] = useState({ running: false, visible: ALL_VISIBLE, paused: false, controllable: false });
  const controls = useRef<Controls | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined" || typeof window.matchMedia !== "function") return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let onScreen = false;
    let paused = false;
    let shown = 0;
    let elapsed = 0;
    let startedAt = 0;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const stop = () => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    const canRun = () => !reducedMotion.matches && onScreen && document.visibilityState !== "hidden";
    // Agenda o que falta do ciclo a partir de `elapsed`; cada notificação aparece uma única vez.
    const play = () => {
      stop();
      startedAt = Date.now();
      setState({ running: true, visible: shown, paused: false, controllable: true });
      phoneDemoSchedule().forEach((at, index) => {
        if (index < shown) return;
        timers.push(
          setTimeout(() => {
            shown = index + 1;
            setState({ running: true, visible: shown, paused: false, controllable: true });
          }, Math.max(0, at - elapsed)),
        );
      });
      timers.push(setTimeout(begin, Math.max(0, PHONE_DEMO_CYCLE_MS - elapsed)));
    };
    const begin = () => {
      elapsed = 0;
      shown = 0;
      play();
    };
    const sync = () => {
      const controllable = !reducedMotion.matches;
      if (reducedMotion.matches) {
        stop();
        setState({ running: false, visible: ALL_VISIBLE, paused, controllable });
        return;
      }
      if (paused) {
        stop();
        setState({ running: false, visible: shown, paused, controllable });
        return;
      }
      if (!canRun()) {
        stop();
        elapsed = 0;
        shown = 0;
        setState({ running: false, visible: ALL_VISIBLE, paused, controllable });
        return;
      }
      begin();
    };

    controls.current = {
      pause: () => {
        paused = true;
        elapsed += Date.now() - startedAt;
        sync();
      },
      resume: () => {
        paused = false;
        if (canRun()) play();
        else sync();
      },
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        onScreen = Boolean(entry?.isIntersecting);
        sync();
      },
      { threshold: 0.35 },
    );
    observer.observe(node);
    reducedMotion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);

    return () => {
      stop();
      controls.current = null;
      observer.disconnect();
      reducedMotion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ref]);

  const toggle = useCallback(() => {
    if (state.paused) controls.current?.resume();
    else controls.current?.pause();
  }, [state.paused]);

  return { ...state, toggle };
}

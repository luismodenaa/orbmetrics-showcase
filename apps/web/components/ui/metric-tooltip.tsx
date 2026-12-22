"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MetricTooltipProps {
  title: string;
  formula?: string;
  description: string;
  source?: string;
  tip?: string;
  className?: string;
  placement?: "auto" | "below";
  align?: "center" | "start";
}

interface TooltipPosition {
  top?: number;
  bottom?: number;
  left: number;
  placement: "above" | "below";
  align: "center" | "start";
  arrowLeft: number;
}

const TOOLTIP_HEIGHT = 420;
const TOOLTIP_WIDTH = 280;
const GAP = 10;

function TooltipContent({
  props,
  position,
  onMouseEnter,
  onMouseLeave,
}: {
  props: Omit<MetricTooltipProps, "className" | "placement" | "align">;
  position: TooltipPosition;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}) {
  const { title, description, formula, source, tip } = props;

  const style: React.CSSProperties = {
    position: "fixed",
    left: position.left,
    ...(position.align === "center" ? { transform: "translateX(-50%)" } : {}),
    ...(position.placement === "above"
      ? { bottom: position.bottom }
      : { top: position.top }),
  };

  const arrowStyle: React.CSSProperties = { left: position.arrowLeft };

  return (
    <div
      role="tooltip"
      style={style}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="z-[9999] w-[280px] rounded-lg border border-border bg-zinc-900 text-zinc-100 shadow-xl backdrop-blur-sm animate-in fade-in duration-150"
    >
      {position.placement === "above" && (
        <>
          <span
            style={arrowStyle}
            className="absolute top-full -translate-x-1/2 border-4 border-transparent border-t-zinc-700"
          />
          <span
            style={arrowStyle}
            className="absolute top-full mt-[-1px] -translate-x-1/2 border-4 border-transparent border-t-zinc-900"
          />
        </>
      )}
      {position.placement === "below" && (
        <>
          <span
            style={arrowStyle}
            className="absolute bottom-full -translate-x-1/2 border-4 border-transparent border-b-zinc-700"
          />
          <span
            style={arrowStyle}
            className="absolute bottom-full mb-[-1px] -translate-x-1/2 border-4 border-transparent border-b-zinc-900"
          />
        </>
      )}

      <div className="p-3 space-y-2 text-left">
        <p className="text-xs font-semibold text-zinc-100 leading-snug">
          {title}
        </p>

        <div className="border-t border-zinc-700" />

        <p className="text-xs text-zinc-400 leading-relaxed">{description}</p>

        {formula && (
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 mb-0.5">
              Fórmula
            </p>
            <p className="text-xs font-mono text-zinc-100 bg-zinc-800 px-2 py-1 rounded">
              {formula}
            </p>
          </div>
        )}

        {source && (
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 mb-0.5">
              Origem
            </p>
            <p className="text-xs text-zinc-400 leading-snug">{source}</p>
          </div>
        )}

        {tip && (
          <div className="flex gap-1.5 bg-indigo-950/60 rounded px-2 py-1.5">
            <span className="text-xs leading-relaxed text-zinc-200">
              💡 {tip}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function resolveHorizontalPosition(
  rect: DOMRect,
  align: "center" | "start",
): { left: number; arrowLeft: number } {
  const triggerCenterX = rect.left + rect.width / 2;

  if (align === "start") {
    const left = Math.min(rect.left, window.innerWidth - TOOLTIP_WIDTH - 8);
    const arrowLeft = Math.min(
      Math.max(12, triggerCenterX - left),
      TOOLTIP_WIDTH - 12,
    );
    return { left, arrowLeft };
  }

  const centerX = triggerCenterX;
  const clampedX = Math.min(
    Math.max(TOOLTIP_WIDTH / 2 + 8, centerX),
    window.innerWidth - TOOLTIP_WIDTH / 2 - 8,
  );
  return { left: clampedX, arrowLeft: TOOLTIP_WIDTH / 2 };
}

function resolveVerticalPlacement(
  rect: DOMRect,
  placementPreference: "auto" | "below",
): "above" | "below" {
  if (placementPreference === "below") return "below";

  const spaceAbove = rect.top;
  const spaceBelow = window.innerHeight - rect.bottom;
  const nearTop = rect.top < TOOLTIP_HEIGHT + GAP;

  if (nearTop || spaceBelow >= TOOLTIP_HEIGHT + GAP) return "below";
  if (spaceAbove >= TOOLTIP_HEIGHT + GAP && spaceAbove >= spaceBelow) return "above";
  return "below";
}

export function MetricTooltip({
  className,
  placement = "auto",
  align = "center",
  ...tooltipProps
}: MetricTooltipProps) {
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState<TooltipPosition>({
    top: 0,
    left: 0,
    placement: "above",
    align: "center",
    arrowLeft: TOOLTIP_WIDTH / 2,
  });
  const [mounted, setMounted] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const calculatePosition = useCallback(() => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const verticalPlacement = resolveVerticalPlacement(rect, placement);
    const { left, arrowLeft } = resolveHorizontalPosition(rect, align);

    if (verticalPlacement === "above") {
      setPosition({
        bottom: window.innerHeight - rect.top + GAP,
        left,
        placement: "above",
        align,
        arrowLeft,
      });
      return;
    }

    setPosition({
      top: rect.bottom + GAP,
      left,
      placement: "below",
      align,
      arrowLeft,
    });
  }, [align, placement]);

  const show = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    calculatePosition();
    setVisible(true);
  }, [calculatePosition]);

  const hide = useCallback(() => {
    hideTimer.current = setTimeout(() => setVisible(false), 80);
  }, []);

  const toggleMobile = useCallback(() => {
    if (!visible) {
      calculatePosition();
      setVisible(true);
    } else {
      setVisible(false);
    }
  }, [visible, calculatePosition]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleMobile();
      }
      if (e.key === "Escape") {
        setVisible(false);
      }
    },
    [toggleMobile],
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Info: ${tooltipProps.title}`}
        aria-expanded={visible}
        className={cn(
          "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full p-0 leading-none text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className,
        )}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={toggleMobile}
        onKeyDown={handleKeyDown}
        tabIndex={0}
      >
        <Info className="block h-3.5 w-3.5" />
      </button>

      {mounted &&
        visible &&
        createPortal(
          <TooltipContent
            props={tooltipProps}
            position={position}
            onMouseEnter={show}
            onMouseLeave={hide}
          />,
          document.body,
        )}
    </>
  );
}

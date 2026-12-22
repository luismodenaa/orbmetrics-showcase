"use client";

import { cn } from "@/lib/utils";

interface MedalBadgeProps {
  status: string | null;
  size?: "sm" | "md";
  className?: string;
}

const MEDAL_CONFIG: Record<string, { label: string; colors: { bg: string; accent: string; check: string; top: string } }> = {
  platinum: {
    label: "MercadoLíder Platinum",
    colors: {
      bg: "fill-slate-400",
      accent: "fill-slate-500",
      check: "fill-white",
      top: "fill-slate-600",
    },
  },
  gold: {
    label: "MercadoLíder Gold",
    colors: {
      bg: "fill-amber-400",
      accent: "fill-amber-500",
      check: "fill-white",
      top: "fill-amber-300",
    },
  },
  silver: {
    label: "MercadoLíder",
    colors: {
      bg: "fill-zinc-300 dark:fill-zinc-500",
      accent: "fill-zinc-400 dark:fill-zinc-600",
      check: "fill-white",
      top: "fill-zinc-200 dark:fill-zinc-400",
    },
  },
};

export function MedalBadge({ status, size = "md", className }: MedalBadgeProps) {
  const normalized = status?.toLowerCase() ?? null;
  const config = normalized ? MEDAL_CONFIG[normalized] : null;

  if (!config) return null;

  const dim = size === "sm" ? "w-8 h-8" : "w-10 h-10";

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <svg
        viewBox="0 0 48 48"
        className={cn(dim, "shrink-0")}
        aria-label={config.label}
      >
        {/* Top bar / crown */}
        <rect x="16" y="2" width="16" height="8" rx="2" className={config.colors.top} />
        {/* Circle body */}
        <circle cx="24" cy="28" r="16" className={config.colors.bg} />
        <circle cx="24" cy="28" r="12" className={config.colors.accent} opacity="0.4" />
        {/* Checkmark */}
        <path
          d="M18 28l4 4 8-8"
          stroke="white"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      {/* <span className="text-xs font-medium text-muted-foreground hidden sm:inline">
        {config.label}
      </span> */}
    </div>
  );
}

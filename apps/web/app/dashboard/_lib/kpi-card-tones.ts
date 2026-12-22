import { cn } from "@/lib/utils";

export type KpiCardTone =
  | "blue"
  | "violet"
  | "cyan"
  | "indigo"
  | "emerald"
  | "teal";

/** Gradiente horizontal sutil — da faixa esquerda; to-card fecha no fundo do card. */
const GRADIENT = {
  blue: "bg-gradient-to-r from-blue-500/[0.05] from-0% via-blue-500/[0.02] via-100% to-card to-100% dark:from-blue-500/[0.06] dark:via-blue-500/[0.012] dark:via-100%",
  violet:
    "bg-gradient-to-r from-violet-500/[0.05] from-0% via-violet-500/[0.02] via-100% to-card to-100% dark:from-violet-500/[0.05] dark:via-violet-500/[0.012] dark:via-100%",
  cyan: "bg-gradient-to-r from-cyan-500/[0.05] from-0% via-cyan-500/[0.02] via-100% to-card to-100% dark:from-cyan-500/[0.05] dark:via-cyan-500/[0.012] dark:via-100%",
  indigo:
    "bg-gradient-to-r from-indigo-500/[0.05] from-0% via-indigo-500/[0.02] via-100% to-card to-100% dark:from-indigo-500/[0.05] dark:via-indigo-500/[0.012] dark:via-100%",
  emerald:
    "bg-gradient-to-r from-emerald-500/[0.05] from-0% via-emerald-500/[0.02] via-100% to-card to-100% dark:from-emerald-500/[0.05] dark:via-emerald-500/[0.012] dark:via-100%",
  teal: "bg-gradient-to-r from-teal-500/[0.05] from-0% via-teal-500/[0.02] via-100% to-card to-100% dark:from-teal-500/[0.05] dark:via-teal-500/[0.012] dark:via-100%",
} as const;

const KPI_CARD_TONE_BORDER: Record<KpiCardTone, string> = {
  blue: "border-l-[3px] border-l-blue-500/80 dark:border-l-blue-400/70",
  violet: "border-l-[3px] border-l-violet-500/80 dark:border-l-violet-400/70",
  cyan: "border-l-[3px] border-l-cyan-600/75 dark:border-l-cyan-400/70",
  indigo: "border-l-[3px] border-l-indigo-500/80 dark:border-l-indigo-400/70",
  emerald: "border-l-[3px] border-l-emerald-500/80 dark:border-l-emerald-400/70",
  teal: "border-l-[3px] border-l-teal-500/80 dark:border-l-teal-400/70",
};

const KPI_CARD_TONE_RING: Record<KpiCardTone, string> = {
  blue: "ring-blue-500/[0.10] dark:ring-blue-400/10",
  violet: "ring-violet-500/[0.10] dark:ring-violet-400/10",
  cyan: "ring-cyan-500/[0.10] dark:ring-cyan-400/10",
  indigo: "ring-indigo-500/[0.10] dark:ring-indigo-400/10",
  emerald: "ring-emerald-500/[0.10] dark:ring-emerald-400/10",
  teal: "ring-teal-500/[0.10] dark:ring-teal-400/10",
};

export function kpiCardToneClass(tone: KpiCardTone): string {
  return cn(KPI_CARD_TONE_BORDER[tone], GRADIENT[tone], KPI_CARD_TONE_RING[tone]);
}

/** Faixa lateral esquerda — skeletons de loading. */
export function kpiCardToneBorderClass(tone: KpiCardTone): string {
  return KPI_CARD_TONE_BORDER[tone];
}

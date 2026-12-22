import {
  AlertTriangle,
  CheckCircle2,
  Info,
  PiggyBank,
  TrendingUp,
  WalletCards,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InsightMetric } from "@/components/dashboard/insight-metric";
import { AdsDiagnosticGuideShell } from "./ads-diagnostic-guide";
import type {
  AdsCampaignsResponse,
  AdsDiagnosticInsight,
} from "@/lib/types/ads";

const DIAGNOSTIC_TONES: Record<AdsDiagnosticInsight["type"], string> = {
  success: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  growth: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  warning: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  savings: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  info: "bg-muted text-muted-foreground",
};

const DIAGNOSTIC_ICONS: Record<AdsDiagnosticInsight["type"], LucideIcon> = {
  success: CheckCircle2,
  growth: TrendingUp,
  warning: AlertTriangle,
  savings: PiggyBank,
  info: Info,
};

function formatBRL(value: number): string {
  return `R$ ${value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function DiagnosticItem({ diagnostic }: { diagnostic: AdsDiagnosticInsight }) {
  const Icon = DIAGNOSTIC_ICONS[diagnostic.type];
  const tone = DIAGNOSTIC_TONES[diagnostic.type];

  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5">
      <span
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${tone}`}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
      <p className="text-sm leading-snug text-foreground">{diagnostic.message}</p>
    </div>
  );
}

interface AdsCampaignInsightsProps {
  summary: AdsCampaignsResponse["summary"];
}

export function AdsCampaignInsights({ summary }: AdsCampaignInsightsProps) {
  const hasDiagnostics = summary.diagnostics.length > 0;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Decisões do período
        </CardTitle>
      </CardHeader>
      <CardContent
        className={
          hasDiagnostics
            ? "grid grid-cols-2 items-stretch gap-3 pt-1 pb-5 lg:grid-cols-4"
            : "grid grid-cols-2 items-stretch gap-3 pt-1 lg:grid-cols-4"
        }
      >
        <InsightMetric
          icon={TrendingUp}
          value={summary.readyToScale.count.toLocaleString("pt-BR")}
          label={`campanhas prontas para escalar · ${formatBRL(summary.readyToScale.totalAmount)} em receita`}
          tone="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        />
        <InsightMetric
          icon={AlertTriangle}
          value={summary.outsideGoal.count.toLocaleString("pt-BR")}
          label={`campanhas fora da meta · ${formatBRL(summary.outsideGoal.adSpend)} investidos`}
          tone="bg-destructive/10 text-destructive"
        />
        <InsightMetric
          icon={WalletCards}
          value={formatBRL(summary.potentialSavings.amount)}
          label={`de economia potencial · ${summary.potentialSavings.campaignsCount} campanha(s)`}
          tone="bg-sky-500/10 text-sky-600 dark:text-sky-400"
        />
        <InsightMetric
          icon={Zap}
          value={summary.subinvested.count.toLocaleString("pt-BR")}
          label={`campanhas subinvestidas · ${formatBRL(summary.subinvested.estimatedGrowth)} de potencial`}
          tone="bg-amber-500/10 text-amber-600 dark:text-amber-400"
        />
      </CardContent>

      {hasDiagnostics ? (
        <>
          <div className="border-t border-border/60" />
          <CardHeader className="pb-2 pt-5">
            <AdsDiagnosticGuideShell>
              <CardTitle className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Diagnóstico inteligente ORB
              </CardTitle>
            </AdsDiagnosticGuideShell>
          </CardHeader>
          <CardContent className="pt-1 pb-5">
            <div className="grid gap-2 md:grid-cols-2">
              {summary.diagnostics.map((diagnostic, index) => (
                <DiagnosticItem
                  key={`${diagnostic.type}-${index}`}
                  diagnostic={diagnostic}
                />
              ))}
            </div>
          </CardContent>
        </>
      ) : null}
    </Card>
  );
}

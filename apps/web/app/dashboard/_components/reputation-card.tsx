import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { cn } from "@/lib/utils";
import type {
  DashboardAccountAward,
  SellerReputationData,
} from "@/lib/types/dashboard";
import { AccountHealthPanel } from "./account-health-panel";
import { MedalBadge } from "./medal-badge";

interface ReputationCardProps {
  reputation: SellerReputationData[];
  awards?: DashboardAccountAward[];
  variant?: "default" | "compact";
}

const REPUTATION_TOOLTIP = {
  title: "Reputação do Vendedor",
  description:
    "Dados de reputação da sua conta no marketplace, incluindo métricas de qualidade que impactam sua visibilidade.",
  source: "Marketplace",
  tip: "Mantenha as taxas abaixo dos limites para alcançar ou manter o status.",
};

const CLAIMS_LIMIT = 0.02;
const CANCELLATIONS_LIMIT = 0.015;
const DELAYED_LIMIT = 0.1;

function getRateColor(rate: number | null, limit: number): string {
  if (rate === null || rate === undefined) return "text-muted-foreground";
  if (rate <= limit) return "text-success";
  if (rate <= limit * 2) return "text-warning";
  return "text-destructive";
}

function getLevelColor(levelId: string | null): string {
  if (!levelId) return "bg-muted";
  if (levelId.includes("green")) return "bg-success";
  if (levelId.includes("yellow")) return "bg-amber-400";
  if (levelId.includes("orange")) return "bg-orange-500";
  if (levelId.includes("red")) return "bg-destructive";
  return "bg-muted";
}

function getLevelLabel(levelId: string | null): string {
  if (!levelId) return "Sem dados";
  if (levelId.includes("green")) return "Verde";
  if (levelId.includes("yellow")) return "Amarelo";
  if (levelId.includes("orange")) return "Laranja";
  if (levelId.includes("red")) return "Vermelho";
  return levelId;
}

function formatRate(rate: number | null): string {
  if (rate === null || rate === undefined) return "—";
  return `${(rate * 100).toFixed(1)}%`;
}

export function ReputationCard({
  reputation,
  awards = [],
  variant = "default",
}: ReputationCardProps) {
  if (variant === "compact") {
    return <AccountHealthPanel reputation={reputation} awards={awards} />;
  }

  const defaultRep = reputation.find((entry) => entry.reputation)?.reputation;
  if (!defaultRep) {
    return (
      <Card className="border-l-[3px] border-l-primary/30">
        <CardHeader className="pb-2">
          <CardTitle className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Reputação
            <MetricTooltip {...REPUTATION_TOOLTIP} />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex h-32 items-center justify-center text-sm text-muted-foreground">
            Conecte uma conta para ver sua reputação
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-l-[3px] border-l-primary/30">
      <CardHeader className="pb-2">
        <CardTitle className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Reputação
          <MetricTooltip {...REPUTATION_TOOLTIP} />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span
              className={cn(
                "size-3 shrink-0 rounded-full",
                getLevelColor(defaultRep.levelId),
              )}
            />
            <span className="text-sm font-medium text-foreground">
              {getLevelLabel(defaultRep.levelId)}
            </span>
          </div>
          <MedalBadge status={defaultRep.powerSellerStatus} size="sm" />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <MetricItem
            label="Reclamações"
            value={formatRate(defaultRep.claimsRate)}
            color={getRateColor(defaultRep.claimsRate, CLAIMS_LIMIT)}
          />
          <MetricItem
            label="Atrasos"
            value={formatRate(defaultRep.delayedHandlingTimeRate)}
            color={getRateColor(
              defaultRep.delayedHandlingTimeRate,
              DELAYED_LIMIT,
            )}
          />
          <MetricItem
            label="Cancelamentos"
            value={formatRate(defaultRep.cancellationsRate)}
            color={getRateColor(
              defaultRep.cancellationsRate,
              CANCELLATIONS_LIMIT,
            )}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function MetricItem({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="min-w-0 text-center">
      <p className="mb-0.5 text-[11px] font-medium text-muted-foreground sm:text-xs">
        {label}
      </p>
      <p className={cn("text-sm font-bold", color)}>{value}</p>
    </div>
  );
}

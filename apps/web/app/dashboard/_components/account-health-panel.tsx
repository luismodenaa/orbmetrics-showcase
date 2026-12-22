"use client";

import { useMemo, useState } from "react";
import { Award, ChevronRight, CircleAlert, CircleCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { cn } from "@/lib/utils";
import type {
  DashboardAccountAward,
  SellerReputationData,
} from "@/lib/types/dashboard";
import { MedalBadge } from "./medal-badge";

interface AccountHealthPanelProps {
  reputation: SellerReputationData[];
  awards?: DashboardAccountAward[];
}

type AccountHealth = {
  id: string;
  marketplace: string;
  sellerName: string | null;
  externalId: string | null;
  reputation: SellerReputationData["reputation"];
  award: DashboardAccountAward | null;
};

const MARKETPLACE_LABELS: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
};

const CLAIMS_LIMIT = 0.02;
const CANCELLATIONS_LIMIT = 0.015;
const DELAYED_LIMIT = 0.1;

const REPUTATION_TOOLTIP = {
  title: "Saúde das contas",
  description:
    "Reúne reputação, indicadores de qualidade e progresso das metas por conta conectada.",
  source: "Marketplace e OrbMetrics",
  tip: "Abra uma conta para consultar todos os indicadores sem sobrecarregar a visão geral.",
};

function getMarketplaceLabel(marketplace: string): string {
  return MARKETPLACE_LABELS[marketplace] ?? marketplace.replaceAll("_", " ");
}

function getLevelColor(levelId: string | null): string {
  if (!levelId) return "bg-muted-foreground/25";
  if (levelId.includes("green")) return "bg-success";
  if (levelId.includes("yellow")) return "bg-amber-400";
  if (levelId.includes("orange")) return "bg-orange-500";
  if (levelId.includes("red")) return "bg-destructive";
  return "bg-muted-foreground/25";
}

function getLevelLabel(levelId: string | null): string {
  if (!levelId) return "Sem dados";
  if (levelId.includes("green")) return "Verde";
  if (levelId.includes("yellow")) return "Amarelo";
  if (levelId.includes("orange")) return "Laranja";
  if (levelId.includes("red")) return "Vermelho";
  return levelId;
}

function formatRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) return "—";
  return `${(rate * 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

function formatCompactRevenue(value: number): string {
  if (value >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toLocaleString("pt-BR", {
      minimumFractionDigits: value < 10_000_000 ? 1 : 0,
      maximumFractionDigits: 1,
    })} mi`;
  }
  if (value >= 1_000) {
    return `R$ ${(value / 1_000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1,
    })} mil`;
  }
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatTierLabel(tier: number): string {
  return tier >= 1_000_000
    ? `${Math.round(tier / 1_000_000)}M`
    : tier.toLocaleString("pt-BR");
}

function getSellerLabel(account: AccountHealth): string {
  const raw =
    account.sellerName?.trim() || account.externalId?.trim() || account.id;
  const normalized = raw.replace(/^seller\s+/i, "").trim();

  if (/^[A-Za-z0-9]{10,}$/.test(normalized)) {
    return `Conta ${normalized.slice(0, 4)}…${normalized.slice(-4)}`;
  }
  return normalized;
}

function getPrimarySignal(account: AccountHealth): {
  label: string;
  value: string;
  tone: "positive" | "attention" | "neutral";
} {
  const rep = account.reputation;
  if (!rep) {
    return { label: "Reputação indisponível", value: "", tone: "neutral" };
  }

  const rates = [
    { label: "Reclamações", value: rep.claimsRate, limit: CLAIMS_LIMIT },
    {
      label: "Cancelamentos",
      value: rep.cancellationsRate,
      limit: CANCELLATIONS_LIMIT,
    },
    {
      label: "Atrasos",
      value: rep.delayedHandlingTimeRate,
      limit: DELAYED_LIMIT,
    },
  ].filter(
    (item): item is { label: string; value: number; limit: number } =>
      item.value !== null,
  );

  const highest = rates.sort(
    (a, b) => b.value / b.limit - a.value / a.limit,
  )[0];
  if (!highest) {
    return {
      label: "Indicadores ainda não disponíveis",
      value: "",
      tone: "neutral",
    };
  }
  if (highest.value <= highest.limit) {
    return {
      label: "Indicadores dentro dos limites",
      value: "",
      tone: "positive",
    };
  }

  return {
    label: highest.label,
    value: formatRate(highest.value),
    tone: "attention",
  };
}

function buildAccounts(
  reputation: SellerReputationData[],
  awards: DashboardAccountAward[],
): AccountHealth[] {
  const accounts = new Map<string, AccountHealth>();

  for (const entry of reputation) {
    accounts.set(entry.id, {
      id: entry.id,
      marketplace: entry.marketplace,
      sellerName: entry.sellerName,
      externalId: null,
      reputation: entry.reputation,
      award: null,
    });
  }

  for (const award of awards) {
    const current = accounts.get(award.marketplaceAccountId);
    accounts.set(award.marketplaceAccountId, {
      id: award.marketplaceAccountId,
      marketplace: current?.marketplace ?? award.marketplace,
      sellerName: current?.sellerName ?? award.sellerName,
      externalId: award.externalId,
      reputation: current?.reputation ?? null,
      award,
    });
  }

  return Array.from(accounts.values());
}

export function AccountHealthPanel({
  reputation,
  awards = [],
}: AccountHealthPanelProps) {
  const accounts = useMemo(
    () => buildAccounts(reputation, awards),
    [awards, reputation],
  );
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    null,
  );
  const selectedAccount =
    accounts.find((account) => account.id === selectedAccountId) ?? null;

  if (accounts.length === 0) return null;

  return (
    <>
      <Card size="sm" className="h-fit gap-0 py-0 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border py-3">
          <CardTitle className="inline-flex items-center gap-1.5">
            Saúde das contas
            <MetricTooltip
              {...REPUTATION_TOOLTIP}
              className="size-4 shrink-0 [&_svg]:size-3"
            />
          </CardTitle>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {accounts.length} {accounts.length === 1 ? "conta" : "contas"}
          </span>
        </CardHeader>

        <CardContent className="px-0">
          <div className="divide-y divide-border">
            {accounts.map((account) => (
              <AccountHealthRow
                key={account.id}
                account={account}
                onOpen={() => setSelectedAccountId(account.id)}
              />
            ))}
          </div>
        </CardContent>
      </Card>

      <Drawer
        open={Boolean(selectedAccount)}
        onOpenChange={(open) => !open && setSelectedAccountId(null)}
      >
        {selectedAccount ? (
          <DrawerContent
            title={getSellerLabel(selectedAccount)}
            description={`${getMarketplaceLabel(selectedAccount.marketplace)} · saúde e metas da conta`}
          >
            <AccountHealthDetails account={selectedAccount} />
          </DrawerContent>
        ) : null}
      </Drawer>
    </>
  );
}

function AccountHealthRow({
  account,
  onOpen,
}: {
  account: AccountHealth;
  onOpen: () => void;
}) {
  const signal = getPrimarySignal(account);
  const reputationLabel = getLevelLabel(account.reputation?.levelId ?? null);
  const award = account.award;
  const progress = Math.max(0, Math.min(1, award?.progressRatio ?? 0));

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group/health-row block w-full px-3 py-3 text-left transition-colors hover:bg-muted/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      aria-label={`Ver detalhes de ${getSellerLabel(account)}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cn(
            "mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-muted/50",
            getLevelColor(account.reputation?.levelId ?? null),
          )}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {getSellerLabel(account)}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {getMarketplaceLabel(account.marketplace)} · {reputationLabel}
              </p>
            </div>
            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover/health-row:translate-x-0.5 group-hover/health-row:text-foreground" />
          </div>

          <div className="mt-2 flex items-center justify-between gap-3 text-xs">
            <span
              className={cn(
                "inline-flex min-w-0 items-center gap-1.5",
                signal.tone === "attention"
                  ? "text-warning"
                  : "text-muted-foreground",
              )}
            >
              {signal.tone === "attention" ? (
                <CircleAlert className="size-3.5 shrink-0" />
              ) : signal.tone === "positive" ? (
                <CircleCheck className="size-3.5 shrink-0 text-success" />
              ) : (
                <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/40" />
              )}
              <span className="truncate">{signal.label}</span>
              {signal.value ? (
                <span className="shrink-0 font-semibold tabular-nums">
                  {signal.value}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {account.reputation?.sales60d?.toLocaleString("pt-BR") ?? "—"}{" "}
              vendas
            </span>
          </div>

          {award ? (
            <div className="mt-2.5">
              <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-muted-foreground">
                  {award.nextTier
                    ? `Próxima meta · ${formatTierLabel(award.nextTier)}`
                    : "Maior meta alcançada"}
                </span>
                <span className="shrink-0 font-medium tabular-nums text-primary">
                  {formatCompactRevenue(award.lifetimeRevenue)}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-primary/12">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </button>
  );
}

function AccountHealthDetails({ account }: { account: AccountHealth }) {
  const rep = account.reputation;
  const award = account.award;
  const signal = getPrimarySignal(account);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-background p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Reputação
            </p>
            <div className="mt-2 flex items-center gap-2">
              <span
                className={cn(
                  "size-2.5 rounded-full",
                  getLevelColor(rep?.levelId ?? null),
                )}
              />
              <span className="text-base font-semibold text-foreground">
                {getLevelLabel(rep?.levelId ?? null)}
              </span>
            </div>
          </div>
          {rep?.powerSellerStatus ? (
            <MedalBadge status={rep.powerSellerStatus} size="sm" />
          ) : null}
        </div>

        <div
          className={cn(
            "mt-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
            signal.tone === "attention"
              ? "border-warning/25 bg-warning/8 text-warning"
              : signal.tone === "positive"
                ? "border-success/20 bg-success/8 text-success"
                : "border-border bg-muted/20 text-muted-foreground",
          )}
        >
          {signal.tone === "attention" ? (
            <CircleAlert className="size-4 shrink-0" />
          ) : signal.tone === "positive" ? (
            <CircleCheck className="size-4 shrink-0" />
          ) : (
            <span className="size-2 shrink-0 rounded-full bg-muted-foreground/40" />
          )}
          <span>{signal.label}</span>
          {signal.value ? (
            <strong className="ml-auto tabular-nums">{signal.value}</strong>
          ) : null}
        </div>
      </section>

      <section>
        <h3 className="text-sm font-semibold text-foreground">
          Indicadores de qualidade
        </h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <HealthMetric
            label="Reclamações"
            value={formatRate(rep?.claimsRate)}
          />
          <HealthMetric
            label="Atrasos"
            value={formatRate(rep?.delayedHandlingTimeRate)}
          />
          <HealthMetric
            label="Cancelamentos"
            value={formatRate(rep?.cancellationsRate)}
          />
          <HealthMetric
            label="Avaliações positivas"
            value={formatRate(rep?.positiveRate)}
          />
          <HealthMetric
            label="Vendas em 60 dias"
            value={rep?.sales60d?.toLocaleString("pt-BR") ?? "—"}
          />
          <HealthMetric
            label="Vendas concluídas"
            value={rep?.completedSales?.toLocaleString("pt-BR") ?? "—"}
          />
        </div>
      </section>

      {award ? (
        <section className="rounded-xl border border-primary/20 bg-primary/8 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-primary">
                <Award className="size-4" />
                <h3 className="text-sm font-semibold">Meta de faturamento</h3>
              </div>
              <p className="mt-2 text-xl font-semibold tabular-nums text-foreground">
                {formatCompactRevenue(award.lifetimeRevenue)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {award.nextTier
                  ? `Próxima conquista em R$ ${formatTierLabel(award.nextTier)}`
                  : "Maior faixa de reconhecimento alcançada"}
              </p>
            </div>
            <span className="rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary">
              {formatTierLabel(
                award.currentTier ?? award.nextTier ?? 25_000_000,
              )}
            </span>
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-primary/15">
            <div
              className="h-full rounded-full bg-primary"
              style={{
                width: `${Math.max(0, Math.min(1, award.progressRatio)) * 100}%`,
              }}
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}

function HealthMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-background px-3.5 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-base font-semibold tabular-nums text-foreground">
        {value}
      </p>
    </div>
  );
}

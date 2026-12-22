"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { AdsCampaignListFilters } from "./ads-campaign-list-filters";
import { cn } from "@/lib/utils";
import type { AdsCampaignRow, CampaignHealth } from "@/lib/types/ads";
import { matchesCampaignSearch } from "../_lib/campaign-search";
import { adsCampaignListMetadata } from "@/lib/ads-campaign-presentation";

const HEALTH_LABEL: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "Excelente",
  good: "Bom",
  warning: "Atenção",
  critical: "Crítico",
};

const HEALTH_CLASS: Record<NonNullable<CampaignHealth>, string> = {
  excellent: "bg-success/10 text-success",
  good: "bg-primary/10 text-primary",
  warning: "bg-warning/10 text-warning",
  critical: "bg-destructive/10 text-destructive",
};

interface AdsCampaignListSectionProps {
  campaigns: AdsCampaignRow[];
  period?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  bucket?: string;
  sort?: string;
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function healthStatus(health: CampaignHealth) {
  if (!health) return <span className="text-xs text-muted-foreground">Sem leitura</span>;
  return (
    <span className={cn("inline-flex rounded-md px-2 py-1 text-xs font-medium", HEALTH_CLASS[health])}>
      {HEALTH_LABEL[health]}
    </span>
  );
}

export function AdsCampaignListSection({
  campaigns,
  period,
  dateFrom,
  dateTo,
  status = "all",
  bucket = "all",
  sort = "orb",
}: AdsCampaignListSectionProps) {
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");
  const filteredCampaigns = sortCampaigns(
    campaigns.filter((campaign) => matchesFilters(campaign, status, bucket, search)),
    sort,
  );

  function campaignHref(campaign: AdsCampaignRow): string {
    const params = new URLSearchParams(searchParams.toString());
    params.set("marketplaceAccountId", campaign.marketplaceAccountId);
    if (dateFrom && dateTo) {
      params.set("dateFrom", dateFrom);
      params.set("dateTo", dateTo);
      params.delete("period");
    } else if (period) {
      params.set("period", period);
    }
    return `/dashboard/ads/campanhas/${encodeURIComponent(campaign.campaignId)}?${params.toString()}`;
  }

  return (
    <section className="space-y-3" aria-labelledby="campaign-list-title">
      <div className="flex flex-col gap-1">
        <h2 id="campaign-list-title" className="text-base font-semibold text-foreground">
          Campanhas
        </h2>
        <p className="text-sm text-muted-foreground">
          {filteredCampaigns.length.toLocaleString("pt-BR")} de {campaigns.length.toLocaleString("pt-BR")} campanhas no recorte atual.
        </p>
      </div>

      <AdsCampaignListFilters
        search={search}
        onSearchChange={setSearch}
        onSearchClear={() => setSearch("")}
      />

      {filteredCampaigns.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
          Nenhuma campanha nesta combinação de filtros.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="divide-y divide-border lg:hidden">
            {filteredCampaigns.map((campaign) => (
              <Link
                key={`${campaign.campaignId}:${campaign.marketplaceAccountId}`}
                href={campaignHref(campaign)}
                className="block px-4 py-4 transition-colors hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="line-clamp-2 text-sm font-semibold leading-5 text-foreground">
                      {campaign.campaignName}
                    </h3>
                    <div className="mt-2">{healthStatus(campaign.health)}</div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </div>
                {campaign.recommendation ? (
                  <p className="mt-3 line-clamp-2 text-sm leading-5 text-muted-foreground">
                    {campaign.recommendation}
                  </p>
                ) : null}
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-3">
                  <CampaignValue label="Investimento" value={formatBRL(campaign.adSpend)} />
                  <CampaignValue label="Receita" value={formatBRL(campaign.totalAmount)} />
                  <CampaignValue label="Eficiência" value={`${campaign.roas.toFixed(2)}x · ACOS ${campaign.acos.toFixed(1)}%`} />
                  <CampaignValue
                    label="Resultado"
                    value={
                      campaign.netProfit === null
                        ? "Indisponível"
                        : `${formatBRL(campaign.netProfit)} · ${campaign.netMargin === null ? "Indisponível" : `${campaign.netMargin.toFixed(1)}%`}`
                    }
                    valueClass={
                      campaign.netProfit === null
                        ? "text-muted-foreground"
                        : campaign.netProfit < 0
                          ? "text-destructive"
                          : "text-success"
                    }
                  />
                </dl>
              </Link>
            ))}
          </div>

          <div className="hidden lg:block">
            <table className="w-full table-fixed text-sm">
              <thead>
                <tr className="border-b border-border/60 bg-muted/20 text-xs font-medium text-muted-foreground">
                  <th scope="col" className="w-[32%] px-4 py-3 text-left">Campanha</th>
                  <th scope="col" className="w-[20%] px-4 py-3 text-left">Decisão</th>
                  <th scope="col" className="w-[12%] px-4 py-3 text-right">Investimento</th>
                  <th scope="col" className="w-[12%] px-4 py-3 text-right">Receita</th>
                  <th scope="col" className="w-[12%] px-4 py-3 text-right">Eficiência</th>
                  <th scope="col" className="w-[12%] px-4 py-3 text-right">Resultado</th>
                </tr>
              </thead>
              <tbody>
                {filteredCampaigns.map((campaign) => (
                  <tr
                    key={`${campaign.campaignId}:${campaign.marketplaceAccountId}`}
                    className="border-b border-border/60 last:border-0 transition-colors hover:bg-muted/20"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={campaignHref(campaign)}
                        className="group block min-w-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="flex items-center gap-2 font-medium text-foreground">
                          <span className="truncate" title={campaign.campaignName}>{campaign.campaignName}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden="true" />
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {adsCampaignListMetadata(campaign)}
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 align-top">
                      {healthStatus(campaign.health)}
                      {campaign.recommendation ? (
                        <p className="mt-1 line-clamp-2 text-xs leading-4 text-muted-foreground">
                          {campaign.recommendation}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">
                      {formatBRL(campaign.adSpend)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">
                      {formatBRL(campaign.totalAmount)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <p className="font-semibold text-foreground">{campaign.roas.toFixed(2)}x</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">ACOS {campaign.acos.toFixed(1)}%</p>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <p
                        className={cn(
                          "font-semibold",
                          campaign.netProfit === null
                            ? "text-muted-foreground"
                            : campaign.netProfit < 0
                              ? "text-destructive"
                              : "text-success",
                        )}
                      >
                        {campaign.netProfit === null ? "Indisponível" : formatBRL(campaign.netProfit)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Margem {campaign.netMargin === null ? "Indisponível" : `${campaign.netMargin.toFixed(1)}%`}
                      </p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function CampaignValue({
  label,
  value,
  valueClass,
}: {
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 break-words text-sm font-semibold tabular-nums text-foreground", valueClass)}>
        {value}
      </dd>
    </div>
  );
}

function matchesFilters(
  campaign: AdsCampaignRow,
  status: string,
  bucket: string,
  search: string,
): boolean {
  if (status === "active" && isPaused(campaign)) return false;
  if (status === "paused" && !isPaused(campaign)) return false;
  if (bucket !== "all" && campaign.decisionBucket !== bucket) return false;
  return matchesCampaignSearch(campaign, search);
}

function sortCampaigns(campaigns: AdsCampaignRow[], sort: string): AdsCampaignRow[] {
  return [...campaigns].sort((left, right) => {
    const pausedDifference = Number(isPaused(left)) - Number(isPaused(right));
    if (pausedDifference !== 0) return pausedDifference;
    if (sort === "worst") {
      return right.goalDeviationPercent - left.goalDeviationPercent || right.adSpend - left.adSpend;
    }
    if (sort === "best") return right.roas - left.roas || left.acos - right.acos;
    if (sort === "spend") return right.adSpend - left.adSpend;
    return right.priorityScore - left.priorityScore || right.adSpend - left.adSpend;
  });
}

function isPaused(campaign: AdsCampaignRow): boolean {
  return campaign.decisionBucket === "paused" || campaign.status === "paused" || campaign.status === "archived";
}

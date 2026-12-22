"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { persistLastDateFilter } from "@/lib/last-date-filter";
import type { DashboardPeriod } from "@/lib/types/dashboard";
import { AccountScopeSelector } from "./account-scope-selector";
import { InlineUpdateStatus } from "./async-status";
import {
  DashboardDateFilter,
  DEFAULT_DASHBOARD_DATE_PRESETS,
  type DashboardDatePresetOption,
} from "./dashboard-date-filter";

interface GlobalFilterBarBaseProps {
  companyId?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
  onScopeChange: (
    marketplaceAccountId: string | undefined,
    marketplace?: string,
    companyId?: string,
  ) => void;
  isPending?: boolean;
  autoSelectSingleAccount?: boolean;
  scopeMode?: "all" | "account" | "none";
  scopeAllowedMarketplaces?: readonly string[];
  allowAllAccounts?: boolean;
  emptyAccountLabel?: string;
  persistScopeSelection?: boolean;
  showCompanyInAccountLabel?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}

interface GlobalFilterBarWithDateProps {
  showDateFilter?: true;
  period: DashboardPeriod;
  dateFrom?: string;
  dateTo?: string;
  onPeriodChange: (period: DashboardPeriod) => void;
  onCustomRangeApply: (dateFrom: string, dateTo: string) => void;
  datePresets?: DashboardDatePresetOption[];
  dateDisabledReason?: string;
  maxDate?: string;
  maxRangeDays?: number;
  resetPeriod?: DashboardPeriod;
  getPresetRange?: (period: DashboardPeriod) => {
    dateFrom: string;
    dateTo: string;
  };
  normalizePersistedPeriod?: (
    period: DashboardPeriod,
  ) => DashboardPeriod;
}

interface GlobalFilterBarWithoutDateProps {
  showDateFilter: false;
}

type GlobalFilterBarProps = GlobalFilterBarBaseProps &
  (GlobalFilterBarWithDateProps | GlobalFilterBarWithoutDateProps);

export function GlobalFilterBar(props: GlobalFilterBarProps) {
  const {
    companyId,
    marketplace,
    marketplaceAccountId,
    onScopeChange,
    isPending = false,
    autoSelectSingleAccount = false,
    scopeMode = "all",
    scopeAllowedMarketplaces,
    allowAllAccounts = true,
    emptyAccountLabel,
    persistScopeSelection = true,
    showCompanyInAccountLabel = false,
    leading,
    trailing,
    className,
  } = props;
  const hasDateFilter = props.showDateFilter !== false;
  const scopeFieldCount = scopeMode === "all" ? 3 : scopeMode === "account" ? 1 : 0;
  const fieldCount = scopeFieldCount + (hasDateFilter ? 1 : 0);
  const resolvedDatePresets =
    props.showDateFilter === false
      ? []
      : props.dateDisabledReason
        ? (props.datePresets ?? DEFAULT_DASHBOARD_DATE_PRESETS).map((preset) => ({
            ...preset,
            disabledReason:
              preset.disabledReason ?? props.dateDisabledReason,
          }))
        : (props.datePresets ?? DEFAULT_DASHBOARD_DATE_PRESETS);

  function handlePeriodChange(nextPeriod: DashboardPeriod) {
    if (props.showDateFilter === false) return;
    persistLastDateFilter({
      period: props.normalizePersistedPeriod?.(nextPeriod) ?? nextPeriod,
    });
    props.onPeriodChange(nextPeriod);
  }

  function handleCustomRangeApply(nextDateFrom: string, nextDateTo: string) {
    if (props.showDateFilter === false) return;
    persistLastDateFilter({
      dateFrom: nextDateFrom,
      dateTo: nextDateTo,
    });
    props.onCustomRangeApply(nextDateFrom, nextDateTo);
  }

  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-col gap-3 transition-opacity duration-150",
        className,
      )}
      aria-busy={isPending}
    >
      {leading ? (
        <div className="flex shrink-0 items-center">{leading}</div>
      ) : null}

      <div
        role="group"
        aria-label="Filtros da análise"
        className={cn(
          "relative grid min-w-0 overflow-visible rounded-xl border border-border bg-card",
          fieldCount === 1 && "sm:max-w-md",
          fieldCount === 2 && "md:grid-cols-2",
          fieldCount === 3 && "md:grid-cols-2 xl:grid-cols-3",
          fieldCount >= 4 && "md:grid-cols-2 xl:grid-cols-4",
          isPending && "pointer-events-none opacity-70",
        )}
      >
        {scopeMode !== "none" ? (
          <AccountScopeSelector
            allowCompanyFilter={scopeMode === "all"}
            allowMarketplaceFilter={scopeMode === "all"}
            allowAllAccounts={allowAllAccounts}
            emptyAccountLabel={emptyAccountLabel}
            value={marketplaceAccountId}
            companyId={companyId}
            marketplace={
              scopeAllowedMarketplaces?.length === 1
                ? scopeAllowedMarketplaces[0]
                : marketplace
            }
            allowedMarketplaces={scopeAllowedMarketplaces}
            showCompanyInAccountLabel={showCompanyInAccountLabel}
            autoSelectSingleAccount={autoSelectSingleAccount}
            persistScopeSelection={persistScopeSelection}
            layout="toolbar"
            toolbarHasDate={hasDateFilter}
            toolbarStandalone={scopeMode === "account" && !hasDateFilter}
            onChange={onScopeChange}
          />
        ) : null}

        {props.showDateFilter !== false ? (
          <DashboardDateFilter
            period={props.period}
            dateFrom={props.dateFrom}
            dateTo={props.dateTo}
            onPeriodChange={handlePeriodChange}
            onCustomRangeApply={handleCustomRangeApply}
            presets={resolvedDatePresets}
            customDisabledReason={props.dateDisabledReason}
            maxDate={props.maxDate}
            maxRangeDays={props.maxRangeDays}
            resetPeriod={props.resetPeriod}
            getPresetRange={props.getPresetRange}
            layout="toolbar"
          />
        ) : null}
      </div>

      <InlineUpdateStatus
        visible={isPending}
        label="Atualizando análise com os filtros selecionados…"
      />

      {trailing ? (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
          {trailing}
        </div>
      ) : null}
    </div>
  );
}

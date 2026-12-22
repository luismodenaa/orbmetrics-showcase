"use client";

import { useEffect, useMemo, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { CalendarDays, ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  addDaysLocal,
  diffDateOnlyCalendarDays,
  formatDateOnlyLocal,
} from "@/lib/date.utils";
import {
  dashboardFilterSegmentClassName,
  dashboardFilterSegmentedTrackClassName,
  dashboardFilterTriggerClassName,
} from "@/lib/dashboard-filter-controls";
import { cn } from "@/lib/utils";
import type { DashboardPeriod } from "@/lib/types/dashboard";

export interface DashboardDatePresetOption {
  key: string;
  label: string;
  value?: DashboardPeriod;
  disabledReason?: string;
}

export const DEFAULT_DASHBOARD_DATE_PRESETS: DashboardDatePresetOption[] = [
  { key: "today", label: "Hoje", value: "1d" },
  { key: "yesterday", label: "Ontem", value: "yesterday" },
  { key: "7d", label: "7 dias", value: "7d" },
  { key: "14d", label: "14 dias", value: "14d" },
  { key: "30d", label: "30 dias", value: "30d" },
];

interface DashboardDateFilterProps {
  period: DashboardPeriod;
  dateFrom?: string;
  dateTo?: string;
  onPeriodChange: (period: DashboardPeriod) => void;
  onCustomRangeApply: (dateFrom: string, dateTo: string) => void;
  presets?: DashboardDatePresetOption[];
  maxDate?: string;
  maxRangeDays?: number;
  resetPeriod?: DashboardPeriod;
  customDisabledReason?: string;
  getPresetRange?: (period: DashboardPeriod) => {
    dateFrom: string;
    dateTo: string;
  };
  className?: string;
  layout?: "segments" | "toolbar";
}

function formatDateLabel(value: string): string {
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}

export function getDashboardPresetRange(period: DashboardPeriod) {
  const today = new Date();
  const dateTo =
    period === "yesterday"
      ? formatDateOnlyLocal(addDaysLocal(today, -1))
      : formatDateOnlyLocal(today);
  if (period === "yesterday") return { dateFrom: dateTo, dateTo };

  const days =
    period === "1d" ? 1 : period === "7d" ? 7 : period === "14d" ? 14 : 30;
  return {
    dateFrom: formatDateOnlyLocal(addDaysLocal(today, -(days - 1))),
    dateTo,
  };
}

export function DashboardDateFilter({
  period,
  dateFrom,
  dateTo,
  onPeriodChange,
  onCustomRangeApply,
  presets = DEFAULT_DASHBOARD_DATE_PRESETS,
  maxDate = formatDateOnlyLocal(new Date()),
  maxRangeDays = 365,
  resetPeriod = "1d",
  customDisabledReason,
  getPresetRange = getDashboardPresetRange,
  className,
  layout = "segments",
}: DashboardDateFilterProps) {
  const isCustom = Boolean(dateFrom && dateTo);
  const presetRange = useMemo(
    () => getPresetRange(period),
    [getPresetRange, period],
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [fromValue, setFromValue] = useState(dateFrom ?? presetRange.dateFrom);
  const [toValue, setToValue] = useState(dateTo ?? presetRange.dateTo);
  const [rangeError, setRangeError] = useState<string | null>(null);

  useEffect(() => {
    if (isCustom) {
      setFromValue(dateFrom ?? "");
      setToValue(dateTo ?? "");
      return;
    }
    setFromValue(presetRange.dateFrom);
    setToValue(presetRange.dateTo);
  }, [dateFrom, dateTo, isCustom, presetRange.dateFrom, presetRange.dateTo]);

  function applyCustomRange() {
    const diffDays = diffDateOnlyCalendarDays(fromValue, toValue);
    if (Number.isNaN(diffDays)) {
      setRangeError("Selecione um período válido.");
      return;
    }
    if (diffDays < 0) {
      setRangeError("A data inicial deve ser anterior à data final.");
      return;
    }
    if (fromValue > maxDate || toValue > maxDate) {
      setRangeError(`A data final permitida é ${maxDate.split("-").reverse().join("/")}.`);
      return;
    }
    if (diffDays > maxRangeDays) {
      setRangeError(`O período máximo é de ${maxRangeDays} dias.`);
      return;
    }

    setRangeError(null);
    onCustomRangeApply(fromValue, toValue);
    setPickerOpen(false);
  }

  const customLabel =
    isCustom && dateFrom && dateTo
      ? `${formatDateLabel(dateFrom)} a ${formatDateLabel(dateTo)}`
      : "Personalizado";

  if (layout === "toolbar") {
    const selectedPreset = presets.find(
      (preset) => !isCustom && preset.value === period,
    );
    const currentLabel = isCustom
      ? customLabel
      : (selectedPreset?.label ?? "Selecionar período");

    return (
      <div
        className={cn(
          "flex min-h-16 min-w-0 flex-col justify-center px-4 py-3",
          className,
        )}
      >
        <span className="mb-1 text-xs font-medium text-muted-foreground">
          Período
        </span>
        <Popover.Root open={pickerOpen} onOpenChange={setPickerOpen}>
          <Popover.Trigger
            className="flex min-h-7 w-full min-w-0 items-center gap-2 text-left text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{currentLabel}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </Popover.Trigger>

          <Popover.Portal>
            <Popover.Positioner
              side="bottom"
              align="end"
              sideOffset={8}
              collisionPadding={16}
              className="z-60"
            >
              <Popover.Popup
                aria-label="Selecionar período"
                className="z-60 max-h-[calc(100dvh-2rem)] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-lg outline-none"
              >
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Período da análise
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    Escolha um intervalo pronto ou informe as datas.
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  {presets.map((preset) => {
                    const active =
                      !isCustom && Boolean(preset.value) && period === preset.value;
                    const button = (
                      <button
                        key={preset.key}
                        type="button"
                        disabled={Boolean(preset.disabledReason)}
                        aria-pressed={active}
                        onClick={() => {
                          if (!preset.value) return;
                          onPeriodChange(preset.value);
                          setPickerOpen(false);
                        }}
                        className={cn(
                          "min-h-11 rounded-lg border px-3 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-primary/40 bg-primary/12 text-primary"
                            : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                          preset.disabledReason && "opacity-40",
                        )}
                      >
                        {preset.label}
                      </button>
                    );

                    return preset.disabledReason ? (
                      <Tooltip
                        key={preset.key}
                        content={preset.disabledReason}
                        side="bottom"
                      >
                        <span className="block">{button}</span>
                      </Tooltip>
                    ) : (
                      button
                    );
                  })}
                </div>

                {!customDisabledReason ? (
                  <div className="mt-4 border-t border-border pt-4">
                    <p className="mb-3 text-sm font-medium text-foreground">
                      Período personalizado
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="dashboard-toolbar-date-from"
                          className="mb-1.5 block text-xs font-medium text-muted-foreground"
                        >
                          De
                        </label>
                        <input
                          id="dashboard-toolbar-date-from"
                          type="date"
                          value={fromValue}
                          max={maxDate}
                          onChange={(event) => {
                            setFromValue(event.target.value);
                            setRangeError(null);
                          }}
                          className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="dashboard-toolbar-date-to"
                          className="mb-1.5 block text-xs font-medium text-muted-foreground"
                        >
                          Até
                        </label>
                        <input
                          id="dashboard-toolbar-date-to"
                          type="date"
                          value={toValue}
                          min={fromValue}
                          max={maxDate}
                          onChange={(event) => {
                            setToValue(event.target.value);
                            setRangeError(null);
                          }}
                          className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                    </div>
                    {rangeError ? (
                      <p role="alert" className="mt-2 text-xs text-destructive">
                        {rangeError}
                      </p>
                    ) : null}
                    <div className="mt-4 flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">
                        Máximo de {maxRangeDays} dias
                      </span>
                      <Button size="sm" onClick={applyCustomRange}>
                        Aplicar período
                      </Button>
                    </div>
                  </div>
                ) : null}
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex min-w-0 max-w-full flex-wrap items-center gap-2",
        className,
      )}
    >
      <div className="min-w-0 max-w-full overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className={cn(dashboardFilterSegmentedTrackClassName, "w-max")}>
          {presets.map((preset) => {
            const active =
              !isCustom && Boolean(preset.value) && period === preset.value;
            const button = (
              <button
                key={preset.key}
                type="button"
                disabled={Boolean(preset.disabledReason)}
                aria-pressed={active}
                onClick={() => preset.value && onPeriodChange(preset.value)}
                className={cn(
                  dashboardFilterSegmentClassName(active),
                  "shrink-0",
                  preset.disabledReason && "opacity-40",
                )}
              >
                {preset.label}
              </button>
            );

            return preset.disabledReason ? (
              <Tooltip
                key={preset.key}
                content={preset.disabledReason}
                side="bottom"
              >
                <span className="inline-flex">{button}</span>
              </Tooltip>
            ) : (
              button
            );
          })}
        </div>
      </div>

      <Popover.Root open={pickerOpen} onOpenChange={setPickerOpen}>
        <Tooltip
          content={customDisabledReason ?? ""}
          side="bottom"
          disabled={!customDisabledReason}
        >
          <span className="inline-flex shrink-0">
            <Popover.Trigger
              disabled={Boolean(customDisabledReason)}
              className={cn(
                dashboardFilterTriggerClassName(isCustom),
                customDisabledReason && "opacity-40",
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              {customLabel}
              {isCustom ? (
                <X
                  className="ml-0.5 h-3 w-3 opacity-70 hover:opacity-100"
                  onClick={(event) => {
                    event.stopPropagation();
                    onPeriodChange(resetPeriod);
                  }}
                />
              ) : null}
            </Popover.Trigger>
          </span>
        </Tooltip>

        {!customDisabledReason ? (
          <Popover.Portal>
            <Popover.Positioner
              side="bottom"
              align="end"
              sideOffset={8}
              collisionPadding={16}
              className="z-60"
            >
              <Popover.Popup
                aria-label="Período personalizado"
                className="z-60 max-h-[calc(100dvh-2rem)] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-lg outline-none"
              >
                <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                  Período personalizado
                </p>
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="dashboard-filter-date-from"
                      className="mb-1 block text-xs text-muted-foreground"
                    >
                      De
                    </label>
                    <input
                      id="dashboard-filter-date-from"
                      type="date"
                      value={fromValue}
                      max={maxDate}
                      onChange={(event) => {
                        setFromValue(event.target.value);
                        setRangeError(null);
                      }}
                      className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="dashboard-filter-date-to"
                      className="mb-1 block text-xs text-muted-foreground"
                    >
                      Até
                    </label>
                    <input
                      id="dashboard-filter-date-to"
                      type="date"
                      value={toValue}
                      min={fromValue}
                      max={maxDate}
                      onChange={(event) => {
                        setToValue(event.target.value);
                        setRangeError(null);
                      }}
                      className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                  </div>
                  {rangeError ? (
                    <p className="text-xs text-destructive">{rangeError}</p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    Máximo: {maxRangeDays} dias.
                  </p>
                  <Button
                    size="sm"
                    className="w-full"
                    onClick={applyCustomRange}
                  >
                    Aplicar
                  </Button>
                </div>
              </Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        ) : null}
      </Popover.Root>
    </div>
  );
}

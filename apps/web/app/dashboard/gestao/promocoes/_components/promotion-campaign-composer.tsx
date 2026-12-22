"use client";

import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { addMonths, subSeconds } from "date-fns";
import {
  AlertCircle,
  BadgePercent,
  Check,
  CircleDollarSign,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { MetricTooltip } from "@/components/ui/metric-tooltip";
import { DashboardPagination } from "@/app/dashboard/_components/dashboard-pagination";
import { ListFiltersRow } from "@/app/dashboard/_components/list-filters-row";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { addDaysLocal, formatDateOnlyLocal } from "@/lib/date.utils";
import {
  dashboardFilterSegmentClassName,
  dashboardFilterSegmentedTrackClassName,
} from "@/lib/dashboard-filter-controls";
import { cn } from "@/lib/utils";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import {
  calculateDealPriceForTargetMargin,
  calculatePromotionProfitPreview,
  fetchAccountTaxRatePercent,
  type PromotionProfitPreview,
} from "./promotion-profit-preview";
import {
  applyPromotionDiscount as applyDiscount,
  calculatePromotionDiscountPercent as calculateDiscountPercent,
  getMaximumPromotionDealPrice,
  isPromotionDealPriceAllowed,
  MINIMUM_PROMOTION_DISCOUNT_INPUT_PERCENT,
  MINIMUM_PROMOTION_DISCOUNT_PERCENT,
  roundPromotionMoney as roundMoney,
} from "../_lib/promotion-discount-rules";
import type {
  EnqueuedPromotionMutation,
  PromotionComposerConfig,
  PromotionSellerCampaignParticipation,
} from "@/lib/types/promotions";

export interface PromotionComposerInitialItem {
  mlItemId: string;
  offerId?: string | null;
  refId?: string | null;
  title: string;
  thumbnail: string | null;
  status: string;
  originalPrice: number;
  listingPrice?: number | null;
  priceAutomationEnabled?: boolean | null;
  priceAutomationSyncedAt?: string | null;
  hasVariations?: boolean;
  dealPrice: number;
  dealPriceRequired?: boolean;
  dealPriceReadOnly?: boolean;
  listingPriceReadOnly?: boolean;
  meliPercent?: number | null;
  sellerPercent?: number | null;
  selected: boolean;
  cost: number | null;
  sku?: string | null;
  estimatedMarketplaceFeeRatePercent: number | null;
  estimatedMarketplaceFeeAmount: number | null;
  estimatedShippingCost: number | null;
  financialEstimateSource: "last_single_unit_sale" | "none";
  estimateSourceOrderId: string | null;
  estimateSourceOrderDate: string | null;
  sellerCampaignParticipations?: PromotionSellerCampaignParticipation[];
  availableQty?: number | null;
  soldQty?: number | null;
  topDealPrice?: number | null;
  stock?: number | null;
  stockMin?: number | null;
  stockMax?: number | null;
  stockRequired?: boolean;
}

export interface PromotionComposerPaging {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  offset: number;
  limit: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

interface PromotionComposerItem extends PromotionComposerInitialItem {
  selected: boolean;
  dealPrice: number;
  stock?: number | null;
}

type PromotionComposerMode = "create" | "duplicate" | "participate";

type PromotionComposerSubmitItem = {
  mlItemId: string;
  dealPrice?: number;
  topDealPrice?: number;
  offerId?: string;
  stock?: number;
  listingPrice?: number;
};

interface PromotionCampaignComposerProps {
  accountId: string;
  marketplace: string;
  mode: PromotionComposerMode;
  presentation?: "modal" | "page";
  canEditCosts?: boolean;
  initialName: string;
  initialStartDate?: string | null;
  initialFinishDate?: string | null;
  initialConfig?: PromotionComposerConfig | null;
  campaignFieldsReadOnly?: boolean;
  items: PromotionComposerInitialItem[];
  loadingItems: boolean;
  itemsError: string | null;
  catalogPaging?: PromotionComposerPaging | null;
  onCatalogPageChange?: (page: number) => void;
  onCatalogSearchChange?: (search: string) => void;
  onCatalogCostFilterChange?: (onlyWithCost: boolean) => void;
  onClose: () => void;
  onSuccess: (result: EnqueuedPromotionMutation) => void | Promise<void>;
  marketplaceLabel?: string;
  onSubmit: (input: {
    name?: string;
    startDate?: string;
    finishDate?: string;
    composerConfig: PromotionComposerConfig;
    items: PromotionComposerSubmitItem[];
  }) => Promise<EnqueuedPromotionMutation>;
}

const ITEMS_PER_PAGE = 20;
const LOW_MARGIN_FILTER_PERCENT = 5;
const DECIMAL_FORMATTER = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const composerCardHeaderClassName =
  "gap-0.5 border-b border-border/60 pb-3";
const composerCardTitleClassName =
  "text-xs font-semibold uppercase tracking-wide text-muted-foreground leading-none";
const composerCardDescriptionClassName =
  "line-clamp-2 text-[11px] leading-tight text-muted-foreground";
const composerCardContentClassName = "space-y-3 pt-0";
const composerPricingCardsRowClassName =
  "grid gap-3 lg:grid-cols-2 lg:items-stretch";
const composerPricingCardClassName = "h-full min-w-0 ring-1 ring-foreground/5";
const composerPricingCardContentClassName =
  "flex flex-1 flex-col gap-3 pt-0";
const composerPricingCardFooterClassName =
  "mt-auto flex flex-col gap-3 border-t border-border/60 pt-3 sm:flex-row sm:items-center sm:justify-between";
const composerPricingFeedbackClassName = "space-y-2";
const composerCardFieldsRowClassName = "flex flex-wrap items-end gap-x-4 gap-y-3";
const composerCardFieldClassName = "w-full max-w-44";
const composerCardFieldWideClassName = "w-full max-w-64";
const composerCardNativeInputClassName =
  "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50";

function today(): string {
  return formatDateOnlyLocal(new Date());
}

function inNDays(n: number): string {
  return formatDateOnlyLocal(addDaysLocal(new Date(), n));
}

function toDateInputValue(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return formatDateOnlyLocal(date);
}

function toLocalMlDate(date: string, endOfDay = false): string {
  return `${date}T${endOfDay ? "23:59:59" : "00:00:00"}`;
}

function parseDateOnlyLocal(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day)
  ) {
    return null;
  }
  return date;
}

function maxSellerCampaignFinishDate(startDate: string): string {
  const start = parseDateOnlyLocal(startDate);
  if (!start) return "";
  return formatDateOnlyLocal(subSeconds(addMonths(start, 1), 1));
}

function formatBRL(v: number) {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatCompactNumber(v: number) {
  return v.toLocaleString("pt-BR");
}

function formatCountLabel(count: number, singular: string, plural: string) {
  return `${formatCompactNumber(count)} ${count === 1 ? singular : plural}`;
}

function marginColor(margin: number | null): string {
  if (margin === null) return "text-muted-foreground";
  if (margin >= 20) return "text-emerald-600 dark:text-emerald-400";
  if (margin >= 5) return "text-amber-600 dark:text-amber-400";
  return "text-destructive";
}

function parsePositiveNumber(value: string): number | null {
  const parsed = Number.parseFloat(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function formatCostInput(value: number | null): string {
  if (value == null) return "";
  return DECIMAL_FORMATTER.format(value);
}

function formatCurrencyDigits(digits: string): string {
  if (!digits) return "";
  const cents = Number(digits) / 100;
  return DECIMAL_FORMATTER.format(cents);
}

function parseCurrencyInput(rawValue: string): number | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  const normalized = trimmed.replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatConfigNumber(value?: number | null): string {
  return typeof value === "number" && Number.isFinite(value)
    ? String(Math.round(value * 10) / 10).replace(".", ",")
    : "";
}

function formatInitialBulkDiscount(
  value?: number | null,
  fallbackToTen = true,
): string {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value > MINIMUM_PROMOTION_DISCOUNT_PERCENT
    ? formatConfigNumber(value)
    : fallbackToTen
      ? "10"
      : "";
}

function pricesEqual(a: number, b: number): boolean {
  return Math.abs(roundMoney(a) - roundMoney(b)) <= 0.009;
}

function listingBasePrice(row: PromotionComposerInitialItem): number {
  return typeof row.listingPrice === "number" &&
    Number.isFinite(row.listingPrice) &&
    row.listingPrice > 0
    ? row.listingPrice
    : row.originalPrice;
}

function promotionPreviewOptions(row: PromotionComposerInitialItem) {
  return {
    originalPrice: listingBasePrice(row),
    meliPercent: row.meliPercent ?? null,
    sellerPercent: row.sellerPercent ?? null,
  };
}

function getMeliFundedDiscount(preview: PromotionProfitPreview): number {
  return roundMoney(preview.meliSubsidyAmount ?? 0);
}

interface SellerCampaignMarginComparison {
  participationCount: number;
  bestCampaign: PromotionSellerCampaignParticipation | null;
  bestSellerMarginPercent: number | null;
  currentMarginPercent: number | null;
  currentDealPrice: number;
  bestSellerDealPrice: number | null;
  currentProfitAmount: number | null;
  bestSellerProfitAmount: number | null;
  marginDeltaPercent: number | null;
  recommended: boolean;
}

function roundMarginPercent(value: number): number {
  return Math.round(value * 10) / 10;
}

function buildSellerCampaignMarginComparison(
  row: PromotionComposerInitialItem,
  accountTaxRatePercent: number,
): SellerCampaignMarginComparison | null {
  const participations = row.sellerCampaignParticipations ?? [];
  if (participations.length === 0) return null;

  const currentPreview = calculatePromotionProfitPreview(
    row.dealPrice,
    row.cost,
    accountTaxRatePercent,
    row.estimatedMarketplaceFeeRatePercent,
    row.estimatedShippingCost,
    promotionPreviewOptions(row),
  );
  const currentMarginPercent =
    currentPreview.marginPercent !== null
      ? roundMarginPercent(currentPreview.marginPercent)
      : null;
  const currentProfitAmount =
    currentPreview.profitAmount !== null
      ? roundMoney(currentPreview.profitAmount)
      : null;

  if (
    currentMarginPercent === null ||
    currentPreview.missingCost ||
    currentPreview.missingFinancialEstimate
  ) {
    return {
      participationCount: participations.length,
      bestCampaign: null,
      bestSellerMarginPercent: null,
      currentMarginPercent,
      currentDealPrice: row.dealPrice,
      bestSellerDealPrice: null,
      currentProfitAmount,
      bestSellerProfitAmount: null,
      marginDeltaPercent: null,
      recommended: false,
    };
  }

  const best = participations.reduce<{
    campaign: PromotionSellerCampaignParticipation;
    marginPercent: number;
    profitAmount: number | null;
  } | null>((bestSoFar, participation) => {
    if (participation.dealPrice <= 0) return bestSoFar;

    const preview = calculatePromotionProfitPreview(
      participation.dealPrice,
      row.cost,
      accountTaxRatePercent,
      row.estimatedMarketplaceFeeRatePercent,
      row.estimatedShippingCost,
      {
        originalPrice: participation.originalPrice,
        meliPercent: participation.meliPercent,
        sellerPercent: participation.sellerPercent,
      },
    );

    if (
      preview.marginPercent === null ||
      preview.missingCost ||
      preview.missingFinancialEstimate
    ) {
      return bestSoFar;
    }

    const marginPercent = roundMarginPercent(preview.marginPercent);
    if (bestSoFar && bestSoFar.marginPercent >= marginPercent) {
      return bestSoFar;
    }

    const profitAmount =
      preview.profitAmount !== null ? roundMoney(preview.profitAmount) : null;

    return { campaign: participation, marginPercent, profitAmount };
  }, null);

  if (!best) {
    return {
      participationCount: participations.length,
      bestCampaign: null,
      bestSellerMarginPercent: null,
      currentMarginPercent,
      currentDealPrice: row.dealPrice,
      bestSellerDealPrice: null,
      currentProfitAmount,
      bestSellerProfitAmount: null,
      marginDeltaPercent: null,
      recommended: false,
    };
  }

  const marginDeltaPercent = roundMarginPercent(
    currentMarginPercent - best.marginPercent,
  );

  return {
    participationCount: participations.length,
    bestCampaign: best.campaign,
    bestSellerMarginPercent: best.marginPercent,
    currentMarginPercent,
    currentDealPrice: row.dealPrice,
    bestSellerDealPrice: best.campaign.dealPrice,
    currentProfitAmount,
    bestSellerProfitAmount: best.profitAmount,
    marginDeltaPercent,
    recommended: marginDeltaPercent > 0,
  };
}

function hasListingPriceChange(row: PromotionComposerInitialItem): boolean {
  return typeof row.listingPrice === "number" &&
    Number.isFinite(row.listingPrice) &&
    row.listingPrice > 0 &&
    !pricesEqual(row.listingPrice, row.originalPrice);
}

function listingPriceBlockReason(row: PromotionComposerInitialItem): string | null {
  if (row.listingPriceReadOnly) {
    return "Preço vinculado à oferta do Mercado Livre";
  }
  if (row.hasVariations) {
    return "Anúncio com variações";
  }
  if (row.priceAutomationEnabled === true) {
    return "Preço automatizado no Mercado Livre";
  }
  if (row.priceAutomationEnabled !== false) {
    return "Automação não sincronizada";
  }
  return null;
}

function listingPriceBlockDescription(reason: string): string {
  if (reason === "Anúncio com variações") {
    return "A edição de preço real do anúncio fica bloqueada para itens com variações nesta versão do fluxo. Ajuste o preço no Mercado Livre ou trate as variações em um fluxo específico.";
  }
  if (reason === "Preço automatizado no Mercado Livre") {
    return "O Mercado Livre bloqueia alteração de preço via API para itens com automação de preço ativa.";
  }
  if (reason === "Automação não sincronizada") {
    return "A OrbMetrics ainda não confirmou se este item usa automação de preço no Mercado Livre.";
  }
  if (reason === "Preço vinculado à oferta do Mercado Livre") {
    return "O preço atual serve de base para uma oferta já definida pelo Mercado Livre e não pode ser alterado neste fluxo.";
  }
  return reason;
}

function hasLowPromotionMargin(
  row: PromotionComposerInitialItem,
  accountTaxRatePercent: number,
): boolean {
  if (row.cost === null) return false;

  const preview = calculatePromotionProfitPreview(
    row.dealPrice,
    row.cost,
    accountTaxRatePercent,
    row.estimatedMarketplaceFeeRatePercent,
    row.estimatedShippingCost,
    promotionPreviewOptions(row),
  );

  return (
    preview.marginPercent !== null &&
    preview.marginPercent <= LOW_MARGIN_FILTER_PERCENT
  );
}

function buildSelectedItemsMap(
  rows: PromotionComposerInitialItem[],
): Record<string, PromotionComposerItem> {
  return rows.reduce<Record<string, PromotionComposerItem>>((acc, row) => {
    if (row.selected) {
      acc[row.mlItemId] = { ...row, selected: true };
    }
    return acc;
  }, {});
}

function formatPercent(value: number): string {
  return value.toLocaleString("pt-BR", {
    maximumFractionDigits: 1,
    minimumFractionDigits: 0,
  });
}

function formatDateLabel(value: string): string {
  if (!value) return "Não informado";
  return new Date(`${value}T00:00:00`).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatSellerCampaignNoticeLabel(names: string[]): string {
  const uniqueNames = Array.from(
    new Set(names.map((entry) => entry.trim()).filter(Boolean)),
  );

  if (uniqueNames.length === 0) return "em campanhas do vendedor";
  if (uniqueNames.length === 1) {
    return `na campanha do vendedor ${uniqueNames[0]}`;
  }
  if (uniqueNames.length === 2) {
    return `nas campanhas do vendedor ${uniqueNames[0]} e ${uniqueNames[1]}`;
  }

  return `em campanhas do vendedor como ${uniqueNames[0]} e outras ${uniqueNames.length - 1}`;
}

function ComposerSectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </p>
        {description ? (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

type ComposerRuleFeedbackTone = "neutral" | "warning" | "error";
type CostSaveState = "idle" | "saving" | "saved" | "error";

function CostSaveIndicator({ state }: { state: CostSaveState }) {
  if (state === "saving") {
    return <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />;
  }
  if (state === "saved") {
    return <Check className="h-3 w-3 text-green-500" />;
  }
  if (state === "error") {
    return <AlertCircle className="h-3 w-3 text-destructive" />;
  }
  return null;
}

function ComposerRuleFeedback({
  message,
  tone,
}: {
  message: string;
  tone: ComposerRuleFeedbackTone;
}) {
  if (tone === "error") {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-lg border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-sm font-medium text-destructive"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{message}</span>
      </div>
    );
  }

  if (tone === "warning") {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>{message}</span>
      </div>
    );
  }

  return <p className="text-xs text-muted-foreground">{message}</p>;
}

function SellerCampaignComparisonNotice({
  overlapCount,
  recommendedCount,
  sellerCampaignLabel,
  marketplaceCampaignName,
  filtered,
  onToggleFilter,
}: {
  overlapCount: number;
  recommendedCount: number;
  sellerCampaignLabel: string;
  marketplaceCampaignName: string;
  filtered: boolean;
  onToggleFilter: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-700 dark:text-emerald-300 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-2">
        <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          Dos {formatCountLabel(overlapCount, "anúncio", "anúncios")}{" "}
          {sellerCampaignLabel}, {formatCompactNumber(recommendedCount)}{" "}
          {recommendedCount === 1 ? "fica" : "ficam"} com margem estimada
          melhor nesta campanha do Mercado Livre: {marketplaceCampaignName}.
        </span>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn(
          "h-7 shrink-0 font-semibold shadow-sm",
          filtered
            ? "border-emerald-600/50 bg-card text-emerald-800 hover:bg-emerald-50 dark:border-emerald-400/60 dark:bg-card dark:text-emerald-200 dark:hover:bg-emerald-500/20"
            : "border-emerald-700 bg-emerald-700 text-white hover:border-emerald-800 hover:bg-emerald-800 dark:border-emerald-500 dark:bg-emerald-600 dark:hover:border-emerald-400 dark:hover:bg-emerald-500",
        )}
        onClick={onToggleFilter}
      >
        {filtered ? "Mostrar todos" : "Ver recomendados"}
      </Button>
    </div>
  );
}

export function PromotionCampaignComposer({
  accountId,
  marketplace,
  mode,
  presentation = "modal",
  canEditCosts = false,
  initialName,
  initialStartDate,
  initialFinishDate,
  initialConfig,
  campaignFieldsReadOnly,
  items,
  loadingItems,
  itemsError,
  catalogPaging,
  onCatalogPageChange,
  onCatalogSearchChange,
  onCatalogCostFilterChange,
  onClose,
  onSuccess,
  marketplaceLabel = "Mercado Livre",
  onSubmit,
}: PromotionCampaignComposerProps) {
  const defaultStartDate = campaignFieldsReadOnly ? "" : today();
  const defaultFinishDate = campaignFieldsReadOnly ? "" : inNDays(14);
  const [name, setName] = useState(initialName);
  const [startDate, setStartDate] = useState(
    toDateInputValue(initialStartDate) || defaultStartDate,
  );
  const [finishDate, setFinishDate] = useState(
    toDateInputValue(initialFinishDate) || defaultFinishDate,
  );
  const [search, setSearch] = useState("");
  const [onlyWithCost, setOnlyWithCost] = useState(false);
  const [onlyLowMargin, setOnlyLowMargin] = useState(false);
  const [
    onlyRecommendedSellerCampaignOverlap,
    setOnlyRecommendedSellerCampaignOverlap,
  ] = useState(false);
  const [selectedItemsById, setSelectedItemsById] = useState<
    Record<string, PromotionComposerItem>
  >(() => buildSelectedItemsMap(items));
  const [itemRows, setItemRows] = useState<PromotionComposerItem[]>(items);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [targetMargin, setTargetMargin] = useState(
    formatConfigNumber(initialConfig?.targetMarginPercent),
  );
  const [marginFeedback, setMarginFeedback] = useState<string | null>(null);
  const [marginFeedbackTone, setMarginFeedbackTone] =
    useState<ComposerRuleFeedbackTone>("neutral");
  const [accountTaxRatePercent, setAccountTaxRatePercent] = useState(0);
  const [page, setPage] = useState(1);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [bulkDiscountPercent, setBulkDiscountPercent] = useState(
    formatInitialBulkDiscount(
      initialConfig?.bulkDiscountPercent,
      mode === "create",
    ),
  );
  const [bulkListingPrice, setBulkListingPrice] = useState("");
  const [bulkDealPrice, setBulkDealPrice] = useState("");
  const [fixedPriceFeedback, setFixedPriceFeedback] = useState<string | null>(
    null,
  );
  const [fixedPriceFeedbackTone, setFixedPriceFeedbackTone] =
    useState<ComposerRuleFeedbackTone>("neutral");
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  const [costSaveStates, setCostSaveStates] = useState<
    Record<string, CostSaveState>
  >({});
  const initializedSelectedIdsRef = useRef(
    new Set(Object.keys(selectedItemsById)),
  );
  const usesServerPagination = Boolean(
    catalogPaging && onCatalogPageChange && onCatalogSearchChange,
  );
  const showPromotionFinancials = mode === "participate";

  useEffect(() => {
    setName(initialName);
  }, [initialName]);

  useEffect(() => {
    setStartDate(toDateInputValue(initialStartDate) || defaultStartDate);
    setFinishDate(toDateInputValue(initialFinishDate) || defaultFinishDate);
  }, [defaultFinishDate, defaultStartDate, initialFinishDate, initialStartDate]);

  useEffect(() => {
    const savedTargetMargin = formatConfigNumber(initialConfig?.targetMarginPercent);

    setTargetMargin(savedTargetMargin);
    setBulkDiscountPercent(
      formatInitialBulkDiscount(
        initialConfig?.bulkDiscountPercent,
        mode === "create",
      ),
    );
  }, [
    initialConfig?.bulkDiscountPercent,
    initialConfig?.targetMarginPercent,
    mode,
  ]);

  useEffect(() => {
    const newInitiallySelected = items.filter(
      (item) =>
        item.selected && !initializedSelectedIdsRef.current.has(item.mlItemId),
    );
    if (newInitiallySelected.length === 0) return;

    setSelectedItemsById((prev) => {
      const next = { ...prev };
      newInitiallySelected.forEach((item) => {
        initializedSelectedIdsRef.current.add(item.mlItemId);
        next[item.mlItemId] = { ...item, selected: true };
      });
      return next;
    });
  }, [items]);

  useEffect(() => {
    setItemRows(
      items.map((item) => {
        const selectedItem = selectedItemsById[item.mlItemId];
        if (!selectedItem) return { ...item, selected: false };
        return {
          ...item,
          selected: true,
          dealPrice: selectedItem.dealPrice,
          listingPrice: selectedItem.listingPrice,
          stock: selectedItem.stock,
        };
      }),
    );
  }, [items, selectedItemsById]);

  useEffect(() => {
    let cancelled = false;

    fetchAccountTaxRatePercent(accountId)
      .then((rate) => {
        if (!cancelled) setAccountTaxRatePercent(rate);
      })
      .catch(() => {
        if (!cancelled) setAccountTaxRatePercent(0);
      });

    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const sellerCampaignComparisons = useMemo(() => {
    const comparisons = new Map<string, SellerCampaignMarginComparison>();
    if (!showPromotionFinancials) return comparisons;

    itemRows.forEach((row) => {
      const comparison = buildSellerCampaignMarginComparison(
        row,
        accountTaxRatePercent,
      );
      if (comparison) {
        comparisons.set(row.mlItemId, comparison);
      }
    });

    return comparisons;
  }, [accountTaxRatePercent, itemRows, showPromotionFinancials]);
  const sellerCampaignOverlapCount = sellerCampaignComparisons.size;
  const sellerCampaignRecommendedCount = Array.from(
    sellerCampaignComparisons.values(),
  ).filter((comparison) => comparison.recommended).length;
  const sellerCampaignNoticeLabel = useMemo(
    () =>
      formatSellerCampaignNoticeLabel(
        itemRows.flatMap((row) =>
          (row.sellerCampaignParticipations ?? []).map(
            (participation) => participation.name,
          ),
        ),
      ),
    [itemRows],
  );
  const marketplaceCampaignName =
    name.trim() || initialName.trim() || "campanha selecionada";

  useEffect(() => {
    if (sellerCampaignRecommendedCount === 0) {
      setOnlyRecommendedSellerCampaignOverlap(false);
    }
  }, [sellerCampaignRecommendedCount]);

  const visibleRows = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();

    return itemRows.filter((row) => {
      if (onlyWithCost && row.cost === null) return false;
      if (
        onlyRecommendedSellerCampaignOverlap &&
        !sellerCampaignComparisons.get(row.mlItemId)?.recommended
      ) {
        return false;
      }
      if (
        onlyLowMargin &&
        !hasLowPromotionMargin(row, accountTaxRatePercent)
      ) {
        return false;
      }
      if (usesServerPagination || !normalizedSearch) return true;

      return (
        row.title.toLowerCase().includes(normalizedSearch) ||
        row.mlItemId.toLowerCase().includes(normalizedSearch) ||
        (row.sku?.toLowerCase().includes(normalizedSearch) ?? false)
      );
    });
  }, [
    accountTaxRatePercent,
    itemRows,
    onlyLowMargin,
    onlyRecommendedSellerCampaignOverlap,
    onlyWithCost,
    search,
    sellerCampaignComparisons,
    usesServerPagination,
  ]);

  useEffect(() => {
    setPage(1);
  }, [onlyLowMargin, onlyRecommendedSellerCampaignOverlap]);

  useEffect(() => {
    if (!usesServerPagination) {
      setPage(1);
      return;
    }

    const timeout = window.setTimeout(() => {
      onCatalogSearchChange?.(search);
    }, 300);

    return () => window.clearTimeout(timeout);
  }, [onCatalogSearchChange, search, usesServerPagination]);

  useEffect(() => {
    if (!usesServerPagination) {
      setPage(1);
      return;
    }

    onCatalogCostFilterChange?.(onlyWithCost);
  }, [onCatalogCostFilterChange, onlyWithCost, usesServerPagination]);

  const usesServerPagingForVisibleRows =
    usesServerPagination && !onlyLowMargin && !onlyRecommendedSellerCampaignOverlap;
  const currentPage = usesServerPagingForVisibleRows
    ? (catalogPaging?.page ?? 1)
    : page;
  const totalItems = usesServerPagingForVisibleRows
    ? (catalogPaging?.total ?? visibleRows.length)
    : visibleRows.length;
  const totalPages = usesServerPagingForVisibleRows
    ? Math.max(1, catalogPaging?.totalPages ?? 1)
    : Math.max(1, Math.ceil(visibleRows.length / ITEMS_PER_PAGE));
  useEffect(() => {
    if (!usesServerPagingForVisibleRows) {
      setPage((current) => Math.min(current, totalPages));
    }
  }, [totalPages, usesServerPagingForVisibleRows]);

  const pageStart =
    totalItems > 0
      ? usesServerPagingForVisibleRows
        ? (catalogPaging?.offset ?? 0) + 1
        : (currentPage - 1) * ITEMS_PER_PAGE + 1
      : 0;
  const pageEnd = usesServerPagingForVisibleRows
    ? Math.min((catalogPaging?.offset ?? 0) + visibleRows.length, totalItems)
    : Math.min(currentPage * ITEMS_PER_PAGE, visibleRows.length);
  const paginatedRows = useMemo(
    () =>
      usesServerPagingForVisibleRows
        ? visibleRows
        : visibleRows.slice(pageStart - 1, pageEnd),
    [pageEnd, pageStart, usesServerPagingForVisibleRows, visibleRows],
  );

  const visibleActionRows = usesServerPagingForVisibleRows
    ? paginatedRows
    : visibleRows;
  const selectedRows = useMemo(
    () => Object.values(selectedItemsById),
    [selectedItemsById],
  );
  const selectedPageRows = paginatedRows.filter((row) => row.selected);
  const selectedWithCost = selectedRows.filter((row) => row.cost !== null);
  const selectedWithoutCost = selectedRows.length - selectedWithCost.length;
  const selectedWithoutFinancialEstimate = selectedRows.filter(
    (row) =>
      row.estimatedMarketplaceFeeRatePercent === null ||
      row.estimatedShippingCost === null,
  ).length;
  const canEditListingPrices = true;
  const listingPriceChangeCount =
    selectedRows.filter(hasListingPriceChange).length;
  const averageDiscount =
    selectedRows.length > 0
      ? Math.round(
          (selectedRows.reduce((acc, row) => {
            const basePrice = listingBasePrice(row);
            return (
              acc +
              (calculateDiscountPercent(basePrice, row.dealPrice) ?? 0)
            );
          }, 0) /
            selectedRows.length) *
            10,
        ) / 10
      : 0;
  const selectedProfitPreviews = selectedRows.map((row) =>
    calculatePromotionProfitPreview(
      row.dealPrice,
      row.cost,
      accountTaxRatePercent,
      row.estimatedMarketplaceFeeRatePercent,
      row.estimatedShippingCost,
      promotionPreviewOptions(row),
    ),
  );
  const selectedPromotionSummary = selectedProfitPreviews.reduce(
    (acc, preview) => ({
      meliSubsidyAmount:
        acc.meliSubsidyAmount + getMeliFundedDiscount(preview),
    }),
    {
      meliSubsidyAmount: 0,
    },
  );
  const selectedNegativeRealMarginCount = selectedProfitPreviews.filter(
    (preview) => preview.profitAmount !== null && preview.profitAmount < 0,
  ).length;
  const selectedLowRealMarginCount = selectedProfitPreviews.filter(
    (preview) =>
      preview.profitAmount !== null &&
      preview.profitAmount >= 0 &&
      preview.marginPercent !== null &&
      preview.marginPercent <= LOW_MARGIN_FILTER_PERCENT,
  ).length;
  const projectedProfit =
    selectedProfitPreviews.length > 0 &&
    selectedProfitPreviews.every((preview) => preview.profitAmount !== null)
      ? selectedProfitPreviews.reduce(
          (acc, preview) => acc + (preview.profitAmount ?? 0),
          0,
        )
      : null;
  const selectedMarginValues = selectedProfitPreviews
    .map((preview) => preview.marginPercent)
    .filter((value): value is number => value !== null);
  const estimatedMargin =
    selectedMarginValues.length > 0 &&
    selectedMarginValues.length === selectedRows.length
      ? Math.round(
          (selectedMarginValues.reduce((acc, value) => acc + value, 0) /
            selectedMarginValues.length) *
            10,
        ) / 10
      : null;
  const pricingControlsDisabled =
    loadingItems || itemsError !== null || visibleRows.length === 0;
  const selectedPricingDisabled = selectedRows.length === 0;
  const hasSelectedDealPriceEditable = selectedRows.some(
    (row) => row.dealPriceRequired !== false && !row.dealPriceReadOnly,
  );
  const hasSelectedListingPriceEditable =
    canEditListingPrices &&
    selectedRows.some((row) => listingPriceBlockReason(row) === null);
  const hasMarketplaceLockedSelectedPrices = selectedRows.some(
    (row) => row.dealPriceReadOnly || row.listingPriceReadOnly,
  );
  const bulkListingPriceFilled = bulkListingPrice.trim() !== "";
  const bulkDealPriceFilled = bulkDealPrice.trim() !== "";
  const applyPricingRulesDisabled =
    selectedPricingDisabled || pricingControlsDisabled || !hasSelectedDealPriceEditable;
  const applyFixedPricesDisabled =
    selectedPricingDisabled ||
    pricingControlsDisabled ||
    ((!canEditListingPrices ||
      !bulkListingPriceFilled ||
      !hasSelectedListingPriceEditable) &&
      (!bulkDealPriceFilled || !hasSelectedDealPriceEditable));
  const targetMarginPercent = parsePositiveNumber(targetMargin);
  const hasFinancialEstimateGaps = selectedWithoutFinancialEstimate > 0;

  const title =
    mode === "create"
      ? "Nova campanha"
      : mode === "duplicate"
        ? "Duplicar promoção"
        : "Participar da promoção";
  const description =
    mode === "create"
      ? "Monte a campanha com os itens da conta antes de publicar no marketplace."
      : mode === "duplicate"
        ? "Revise itens, preços e margem antes de copiar a campanha."
        : "Revise os itens elegíveis e o impacto antes de aderir.";
  const submitLabel =
    mode === "create"
      ? "Criar campanha"
      : mode === "duplicate"
        ? "Duplicar campanha"
        : "Participar";
  const confirmTitle =
    mode === "create"
      ? "Confirmar criação da campanha"
      : mode === "duplicate"
        ? "Confirmar duplicação"
        : "Confirmar participação";
  const confirmActionLabel =
    mode === "create"
      ? "Sim, criar campanha"
      : mode === "duplicate"
        ? "Sim, duplicar campanha"
        : "Sim, participar";
  const successTitle =
    mode === "create"
      ? "Promoção enviada para processamento"
      : mode === "duplicate"
        ? "Duplicação enviada para processamento"
        : "Participação enviada para processamento";
  const Icon = mode === "create" ? Plus : mode === "duplicate" ? Copy : BadgePercent;
  const requiresCampaignFields = mode !== "participate";
  const campaignFieldsDisabled = saving || Boolean(campaignFieldsReadOnly);
  const isModalPresentation = presentation === "modal";
  const maxFinishDate = requiresCampaignFields
    ? maxSellerCampaignFinishDate(startDate)
    : "";

  function setSelectionForRows(
    rows: PromotionComposerItem[],
    checked: boolean,
  ) {
    setMarginFeedback(null);
    const targetIds = new Set(rows.map((row) => row.mlItemId));
    setItemRows((prev) =>
      prev.map((row) =>
        targetIds.has(row.mlItemId) ? { ...row, selected: checked } : row,
      ),
    );
    setSelectedItemsById((prev) => {
      const next = { ...prev };
      rows.forEach((row) => {
        if (checked) {
          next[row.mlItemId] = { ...row, selected: true };
        } else {
          delete next[row.mlItemId];
        }
      });
      return next;
    });
  }

  function toggleSelect(mlItemId: string) {
    setMarginFeedback(null);
    const row = itemRows.find((item) => item.mlItemId === mlItemId);
    if (!row) return;

    const nextSelected = !row.selected;
    const nextRow = { ...row, selected: nextSelected };
    setItemRows((prev) =>
      prev.map((item) => (item.mlItemId === mlItemId ? nextRow : item)),
    );
    setSelectedItemsById((prev) => {
      const next = { ...prev };
      if (nextSelected) {
        next[mlItemId] = { ...nextRow, selected: true };
      } else {
        delete next[mlItemId];
      }
      return next;
    });
  }

  function updatePrice(mlItemId: string, value: string) {
    const num = Number.parseFloat(value);
    if (Number.isNaN(num) || num <= 0) return;

    setItemRows((prev) =>
      prev.map((row) =>
        row.mlItemId === mlItemId ? { ...row, dealPrice: num } : row,
      ),
    );
    setSelectedItemsById((prev) => {
      const selectedItem = prev[mlItemId];
      if (!selectedItem) return prev;
      return {
        ...prev,
        [mlItemId]: { ...selectedItem, dealPrice: num },
      };
    });
  }

  function updateDiscountPercent(mlItemId: string, value: string) {
    const discountPercent = parsePositiveNumber(value);
    if (
      discountPercent === null ||
      discountPercent <= MINIMUM_PROMOTION_DISCOUNT_PERCENT ||
      discountPercent >= 100
    ) {
      return;
    }

    const applyToRow = (row: PromotionComposerItem): PromotionComposerItem => {
      if (
        row.mlItemId !== mlItemId ||
        row.dealPriceReadOnly ||
        row.dealPriceRequired === false
      ) {
        return row;
      }

      return {
        ...row,
        dealPrice: applyDiscount(listingBasePrice(row), discountPercent),
      };
    };

    setMarginFeedback(null);
    setItemRows((prev) => prev.map(applyToRow));
    setSelectedItemsById((prev) => {
      const selectedItem = prev[mlItemId];
      if (!selectedItem) return prev;
      return {
        ...prev,
        [mlItemId]: applyToRow(selectedItem),
      };
    });
  }

  function updateListingPrice(mlItemId: string, value: string) {
    if (!canEditListingPrices) return;
    const trimmed = value.trim();
    const parsed = trimmed === "" ? null : parsePositiveNumber(trimmed);
    if (trimmed !== "" && parsed === null) return;

    const applyToRow = (row: PromotionComposerItem): PromotionComposerItem => {
      if (row.mlItemId !== mlItemId) return row;
      if (listingPriceBlockReason(row)) return row;

      const previousBase = listingBasePrice(row);
      const nextListingPrice =
        parsed !== null && !pricesEqual(parsed, row.originalPrice)
          ? roundMoney(parsed)
          : null;
      const nextBase = nextListingPrice ?? row.originalPrice;
      const currentDiscount =
        calculateDiscountPercent(previousBase, row.dealPrice) ??
        parsePositiveNumber(bulkDiscountPercent) ??
        10;
      const nextDealPrice =
        row.dealPriceRequired === false
          ? row.dealPrice
          : applyDiscount(
              nextBase,
              Math.max(
                currentDiscount,
                MINIMUM_PROMOTION_DISCOUNT_INPUT_PERCENT,
              ),
            );
      const maxDealPrice = getMaximumPromotionDealPrice(nextBase);

      return {
        ...row,
        listingPrice: nextListingPrice,
        dealPrice:
          maxDealPrice !== null && nextDealPrice > maxDealPrice
            ? maxDealPrice
            : roundMoney(nextDealPrice),
      };
    };

    setMarginFeedback(null);
    setItemRows((prev) => prev.map(applyToRow));
    setSelectedItemsById((prev) => {
      const selectedItem = prev[mlItemId];
      if (!selectedItem) return prev;
      return {
        ...prev,
        [mlItemId]: applyToRow(selectedItem),
      };
    });
  }

  function updateStock(mlItemId: string, value: string) {
    const num = Number.parseInt(value, 10);
    if (Number.isNaN(num) || num < 1) return;

    setItemRows((prev) =>
      prev.map((row) =>
        row.mlItemId === mlItemId ? { ...row, stock: num } : row,
      ),
    );
    setSelectedItemsById((prev) => {
      const selectedItem = prev[mlItemId];
      if (!selectedItem) return prev;
      return {
        ...prev,
        [mlItemId]: { ...selectedItem, stock: num },
      };
    });
  }

  function setCostSaveState(mlItemId: string, state: CostSaveState) {
    setCostSaveStates((prev) => ({ ...prev, [mlItemId]: state }));
    if (state === "saved" || state === "error") {
      window.setTimeout(() => {
        setCostSaveStates((prev) => {
          if (prev[mlItemId] !== state) return prev;
          const next = { ...prev };
          delete next[mlItemId];
          return next;
        });
      }, 2000);
    }
  }

  function updateCostDraft(mlItemId: string, rawValue: string) {
    const digits = rawValue.replace(/\D/g, "");
    setCostDrafts((prev) => ({
      ...prev,
      [mlItemId]: formatCurrencyDigits(digits),
    }));
  }

  async function saveCost(mlItemId: string, rawValue: string) {
    if (!canEditCosts) return;
    const row = itemRows.find((item) => item.mlItemId === mlItemId);
    if (!row) return;

    const parsed = parseCurrencyInput(rawValue);
    if (rawValue.trim() !== "" && parsed === null) return;
    if (parsed === row.cost) return;

    setCostSaveState(mlItemId, "saving");

    try {
      const res = await fetch("/api/items/bulk-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [
            {
              externalId: mlItemId,
              marketplace,
              marketplaceAccountId: accountId,
              cost: parsed,
            },
          ],
        }),
      });

      if (!res.ok) throw new Error("Falha ao salvar custo");

      setCostDrafts((prev) => ({
        ...prev,
        [mlItemId]: formatCostInput(parsed),
      }));
      setItemRows((prev) =>
        prev.map((item) =>
          item.mlItemId === mlItemId ? { ...item, cost: parsed } : item,
        ),
      );
      setSelectedItemsById((prev) => {
        const selectedItem = prev[mlItemId];
        if (!selectedItem) return prev;
        return {
          ...prev,
          [mlItemId]: { ...selectedItem, cost: parsed },
        };
      });
      setCostSaveState(mlItemId, "saved");
    } catch {
      setCostSaveState(mlItemId, "error");
    }
  }

  function selectVisible(checked: boolean) {
    setSelectionForRows(visibleActionRows, checked);
  }

  function selectPage(checked: boolean) {
    setSelectionForRows(paginatedRows, checked);
  }

  function applyPricingRules() {
    setMarginFeedbackTone("neutral");
    setFixedPriceFeedback(null);

    const discount = parsePositiveNumber(bulkDiscountPercent);
    if (
      discount === null ||
      discount <= MINIMUM_PROMOTION_DISCOUNT_PERCENT ||
      discount >= 100
    ) {
      setMarginFeedbackTone("error");
      setMarginFeedback("Informe um desconto maior que 5% e menor que 99,9%.");
      return;
    }

    const hasMarginRule = targetMargin.trim() !== "";
    const margin = hasMarginRule ? parsePositiveNumber(targetMargin) : null;
    if (hasMarginRule && (margin === null || margin >= 80)) {
      setMarginFeedbackTone("error");
      setMarginFeedback("Informe uma margem mínima entre 0,1% e 79,9%.");
      return;
    }

    const targetRows = selectedRows;
    if (targetRows.length === 0) {
      setMarginFeedbackTone("error");
      setMarginFeedback(
        "Selecione itens na lista para aplicar desconto e margem.",
      );
      return;
    }
    if (!hasSelectedDealPriceEditable) {
      setMarginFeedbackTone("warning");
      setMarginFeedback(
        "Esta campanha tem preço definido pelo Mercado Livre. O desconto e a margem mínima não alteram o preço promocional desses itens.",
      );
      return;
    }

    const adjustedRowsById = new Map<string, PromotionComposerItem>();
    let adjusted = 0;
    let protectedByMargin = 0;
    let kept = 0;
    let marketplaceLocked = 0;
    let withoutCost = 0;
    let withoutFinancialEstimate = 0;
    let removedToProtectMargin = 0;
    let removedToRespectMinimumDiscount = 0;
    let adjustedByMinimumDiscount = 0;

    targetRows.forEach((row) => {
      if (row.dealPriceReadOnly || row.dealPriceRequired === false) {
        marketplaceLocked++;
        adjustedRowsById.set(row.mlItemId, row);
        return;
      }

      const basePrice = listingBasePrice(row);
      const discountedPrice = applyDiscount(basePrice, discount);
      let nextDealPrice = discountedPrice;

      if (margin !== null) {
        const minimumDealPrice = calculateDealPriceForTargetMargin(
          row.cost,
          margin,
          accountTaxRatePercent,
          row.estimatedMarketplaceFeeRatePercent,
          row.estimatedShippingCost,
          {
            originalPrice: basePrice,
            meliPercent: row.meliPercent ?? null,
          },
        );

        if (minimumDealPrice === null) {
          if (row.cost === null || row.cost <= 0) {
            withoutCost++;
          } else if (
            row.estimatedMarketplaceFeeRatePercent === null ||
            row.estimatedShippingCost === null
          ) {
            withoutFinancialEstimate++;
          } else {
            removedToProtectMargin++;
            adjustedRowsById.set(row.mlItemId, {
              ...row,
              selected: false,
              dealPrice: basePrice,
            });
            return;
          }
        } else if (minimumDealPrice >= basePrice) {
          removedToProtectMargin++;
          adjustedRowsById.set(row.mlItemId, {
            ...row,
            selected: false,
            dealPrice: basePrice,
          });
          return;
        } else if (minimumDealPrice > discountedPrice) {
          nextDealPrice = minimumDealPrice;
          protectedByMargin++;
        }
      }

      const maxDealPrice = getMaximumPromotionDealPrice(basePrice);
      if (maxDealPrice !== null && nextDealPrice > maxDealPrice) {
        if (margin !== null) {
          removedToRespectMinimumDiscount++;
          adjustedRowsById.set(row.mlItemId, {
            ...row,
            selected: false,
            dealPrice: maxDealPrice,
          });
          return;
        }

        nextDealPrice = maxDealPrice;
        adjustedByMinimumDiscount++;
      }

      const roundedDealPrice = roundMoney(nextDealPrice);
      if (roundedDealPrice === row.dealPrice) {
        kept++;
      } else {
        adjusted++;
      }

      adjustedRowsById.set(row.mlItemId, {
        ...row,
        selected: true,
        dealPrice: roundedDealPrice,
      });
    });

    setItemRows((prev) =>
      prev.map((row) => adjustedRowsById.get(row.mlItemId) ?? row),
    );
    setSelectedItemsById((prev) => {
      const next = { ...prev };
      adjustedRowsById.forEach((row, mlItemId) => {
        if (row.selected) {
          next[mlItemId] = row;
        } else {
          delete next[mlItemId];
        }
      });
      return next;
    });

    if (
      removedToProtectMargin > 0 ||
      removedToRespectMinimumDiscount > 0 ||
      marketplaceLocked > 0
    ) {
      setMarginFeedbackTone("warning");
    }
    setMarginFeedback(
      [
        `${targetRows.length} item(ns) processado(s)`,
        adjusted > 0 ? `${adjusted} preço(s) alterado(s)` : null,
        protectedByMargin > 0
          ? `${protectedByMargin} protegido(s) pela margem mínima`
          : null,
        marketplaceLocked > 0
          ? `${marketplaceLocked} com preço promocional definido pelo Mercado Livre`
          : null,
        withoutCost > 0 && margin !== null
          ? `${withoutCost} sem custo, só desconto aplicado`
          : null,
        withoutFinancialEstimate > 0 && margin !== null
          ? `${withoutFinancialEstimate} sem estimativas de taxa/frete, só desconto aplicado`
          : null,
        removedToProtectMargin > 0
          ? `${removedToProtectMargin} item(ns) saíram da seleção para proteger a margem mínima`
          : null,
        adjustedByMinimumDiscount > 0
          ? `${adjustedByMinimumDiscount} ajustado(s) ao desconto mínimo do Mercado Livre`
          : null,
        removedToRespectMinimumDiscount > 0
          ? `${removedToRespectMinimumDiscount} item(ns) saíram da seleção porque margem mínima e desconto maior que 5% não cabem juntos`
          : null,
        kept > 0 ? `${kept} sem alteração` : null,
      ]
        .filter(Boolean)
        .join(" • "),
    );
  }

  function applyFixedPrices() {
    setFixedPriceFeedbackTone("neutral");
    setMarginFeedback(null);

    const listingPrice =
      canEditListingPrices && bulkListingPrice.trim() !== ""
        ? parsePositiveNumber(bulkListingPrice)
        : null;
    const dealPrice =
      bulkDealPrice.trim() !== "" ? parsePositiveNumber(bulkDealPrice) : null;

    if (
      canEditListingPrices &&
      bulkListingPrice.trim() !== "" &&
      listingPrice === null
    ) {
      setFixedPriceFeedbackTone("error");
      setFixedPriceFeedback("Informe um preço atual válido.");
      return;
    }
    if (bulkDealPrice.trim() !== "" && dealPrice === null) {
      setFixedPriceFeedbackTone("error");
      setFixedPriceFeedback("Informe um preço promocional válido.");
      return;
    }
    if (listingPrice === null && dealPrice === null) {
      setFixedPriceFeedbackTone("error");
      setFixedPriceFeedback("Preencha pelo menos um preço para aplicar.");
      return;
    }
    if (selectedRows.length === 0) {
      setFixedPriceFeedbackTone("error");
      setFixedPriceFeedback("Selecione itens na lista para aplicar preços.");
      return;
    }
    if (
      (!canEditListingPrices || listingPrice === null || !hasSelectedListingPriceEditable) &&
      (dealPrice === null || !hasSelectedDealPriceEditable)
    ) {
      setFixedPriceFeedbackTone("warning");
      setFixedPriceFeedback(
        "Esta campanha tem preço definido pelo Mercado Livre. A OrbMetrics não altera preço atual nem preço promocional desses itens.",
      );
      return;
    }

    const roundedListingPrice =
      listingPrice !== null ? roundMoney(listingPrice) : null;
    const roundedDealPrice = dealPrice !== null ? roundMoney(dealPrice) : null;
    const adjustedRowsById = new Map<string, PromotionComposerItem>();
    let listingChanged = 0;
    let listingBlocked = 0;
    let dealChanged = 0;
    let dealBlocked = 0;
    let dealInvalid = 0;
    let dealSkipped = 0;
    let unchanged = 0;

    selectedRows.forEach((row) => {
      let nextRow = row;
      const listingBlockReason =
        roundedListingPrice !== null ? listingPriceBlockReason(row) : null;
      const nextListingPrice =
        roundedListingPrice !== null &&
        !listingBlockReason &&
        !pricesEqual(roundedListingPrice, row.originalPrice)
          ? roundedListingPrice
          : null;
      const nextBase =
        roundedListingPrice !== null && !listingBlockReason
          ? roundedListingPrice
          : listingBasePrice(row);

      if (
        roundedDealPrice !== null &&
        row.dealPriceRequired !== false &&
        !row.dealPriceReadOnly &&
        !isPromotionDealPriceAllowed(nextBase, roundedDealPrice)
      ) {
        dealInvalid++;
        adjustedRowsById.set(row.mlItemId, row);
        return;
      }

      if (roundedListingPrice !== null) {
        if (listingBlockReason) {
          listingBlocked++;
        } else {
          const previousBase = listingBasePrice(row);
          const currentDiscount =
            calculateDiscountPercent(previousBase, row.dealPrice) ??
            parsePositiveNumber(bulkDiscountPercent) ??
            10;
          const recalculatedDealPrice =
            row.dealPriceRequired === false || row.dealPriceReadOnly
              ? row.dealPrice
              : applyDiscount(
                  nextBase,
                  Math.max(
                    currentDiscount,
                    MINIMUM_PROMOTION_DISCOUNT_INPUT_PERCENT,
                  ),
                );
          const maxDealPrice = getMaximumPromotionDealPrice(nextBase);

          nextRow = {
            ...nextRow,
            listingPrice: nextListingPrice,
            dealPrice:
              row.dealPriceRequired === false || row.dealPriceReadOnly
                ? row.dealPrice
                : roundMoney(
                    maxDealPrice !== null &&
                      recalculatedDealPrice > maxDealPrice
                      ? maxDealPrice
                      : recalculatedDealPrice,
                  ),
          };

          if (!pricesEqual(listingBasePrice(row), nextBase)) {
            listingChanged++;
          }
        }
      }

      if (roundedDealPrice !== null) {
        if (row.dealPriceReadOnly) {
          dealBlocked++;
        } else if (row.dealPriceRequired === false) {
          dealSkipped++;
        } else {
          if (!pricesEqual(nextRow.dealPrice, roundedDealPrice)) {
            dealChanged++;
          }
          nextRow = { ...nextRow, dealPrice: roundedDealPrice };
        }
      }

      if (
        pricesEqual(listingBasePrice(row), listingBasePrice(nextRow)) &&
        pricesEqual(row.dealPrice, nextRow.dealPrice)
      ) {
        unchanged++;
      }

      adjustedRowsById.set(row.mlItemId, nextRow);
    });

    setItemRows((prev) =>
      prev.map((row) => adjustedRowsById.get(row.mlItemId) ?? row),
    );
    setSelectedItemsById((prev) => {
      const next = { ...prev };
      adjustedRowsById.forEach((row, mlItemId) => {
        next[mlItemId] = { ...row, selected: true };
      });
      return next;
    });

    if (
      listingBlocked > 0 ||
      dealBlocked > 0 ||
      dealInvalid > 0 ||
      dealSkipped > 0
    ) {
      setFixedPriceFeedbackTone("warning");
    }

    setFixedPriceFeedback(
      [
        `${selectedRows.length} item(ns) processado(s)`,
        listingChanged > 0 ? `${listingChanged} preço(s) atual(is) alterado(s)` : null,
        dealChanged > 0 ? `${dealChanged} preço(s) promocional(is) alterado(s)` : null,
        listingBlocked > 0
          ? `${listingBlocked} com preço atual bloqueado por Mercado Livre, automação ou variação`
          : null,
        dealBlocked > 0
          ? `${dealBlocked} com preço promocional definido pelo Mercado Livre`
          : null,
        dealInvalid > 0
          ? `${dealInvalid} ignorado(s) porque o preço promocional não respeita desconto maior que 5%`
          : null,
        dealSkipped > 0
          ? `${dealSkipped} sem campo de preço promocional nesta campanha`
          : null,
        unchanged > 0 ? `${unchanged} sem alteração` : null,
      ]
        .filter(Boolean)
        .join(" • "),
    );
  }

  function validateSubmit() {
    if (requiresCampaignFields && !name.trim()) {
      setSaveError("Informe um nome para a campanha.");
      return false;
    }
    if (requiresCampaignFields && (!startDate || !finishDate)) {
      setSaveError("Informe as datas de início e fim.");
      return false;
    }
    if (
      requiresCampaignFields &&
      new Date(finishDate) <= new Date(startDate)
    ) {
      setSaveError("A data de fim deve ser posterior à data de início.");
      return false;
    }
    if (
      requiresCampaignFields &&
      maxFinishDate &&
      finishDate > maxFinishDate
    ) {
      setSaveError(
        `O Mercado Livre permite campanhas do vendedor por no máximo 1 mês. Ajuste a data de fim para até ${formatDateLabel(maxFinishDate)}.`,
      );
      return false;
    }
    if (selectedRows.length === 0) {
      setSaveError("Selecione ao menos um item para a campanha.");
      return false;
    }
    const missingPrice = selectedRows.find(
      (row) => row.dealPriceRequired !== false && row.dealPrice <= 0,
    );
    if (missingPrice) {
      setSaveError("Informe preço promocional válido para todos os selecionados.");
      return false;
    }
    const blockedListingPrice = selectedRows.find(
      (row) =>
        canEditListingPrices &&
        hasListingPriceChange(row) &&
        listingPriceBlockReason(row),
    );
    if (blockedListingPrice) {
      const reason = listingPriceBlockReason(blockedListingPrice);
      setSaveError(
        `Não é possível alterar o preço real de ${blockedListingPrice.title}: ${reason}.`,
      );
      return false;
    }
    const invalidDiscount = selectedRows.find(
      (row) =>
        row.dealPriceRequired !== false &&
        (!isPromotionDealPriceAllowed(listingBasePrice(row), row.dealPrice) ||
          (typeof row.topDealPrice === "number" &&
            row.topDealPrice > 0 &&
            !isPromotionDealPriceAllowed(
              listingBasePrice(row),
              row.topDealPrice,
            ))),
    );
    if (invalidDiscount) {
      const maxDealPrice = getMaximumPromotionDealPrice(
        listingBasePrice(invalidDiscount),
      );
      setSaveError(
        `O Mercado Livre exige desconto maior que 5%. Ajuste ${invalidDiscount.title} para no máximo ${formatBRL(maxDealPrice ?? listingBasePrice(invalidDiscount))}.`,
      );
      return false;
    }
    const missingStock = selectedRows.find(
      (row) => row.stockRequired && (!row.stock || row.stock < 1),
    );
    if (missingStock) {
      setSaveError("Informe estoque válido para todos os itens de oferta relâmpago.");
      return false;
    }
    setSaveError(null);
    return true;
  }

  function handleSubmitRequest() {
    if (!validateSubmit()) return;
    setConfirmOpen(true);
  }

  async function handleSubmit() {
    setSaving(true);
    setSaveError(null);
    setConfirmOpen(false);
    try {
      const composerConfig: PromotionComposerConfig = {
        bulkDiscountPercent: parsePositiveNumber(bulkDiscountPercent),
        targetMarginPercent,
        accountTaxRatePercent,
      };
      capturePosthogEvent(POSTHOG_WEB_EVENTS.promotionCampaignSubmitted, {
        mode,
        item_count: selectedRows.length,
      });
      const result = await onSubmit({
        ...(requiresCampaignFields || name.trim() ? { name: name.trim() } : {}),
        ...(startDate ? { startDate: toLocalMlDate(startDate) } : {}),
        ...(finishDate ? { finishDate: toLocalMlDate(finishDate, true) } : {}),
        composerConfig,
        items: selectedRows.map((row) => ({
          mlItemId: row.mlItemId,
          ...(row.dealPriceRequired !== false
            ? { dealPrice: row.dealPrice }
            : {}),
          ...(row.topDealPrice ? { topDealPrice: row.topDealPrice } : {}),
          ...(row.offerId ? { offerId: row.offerId } : {}),
          ...(row.stock ? { stock: row.stock } : {}),
          ...(canEditListingPrices && hasListingPriceChange(row)
            ? { listingPrice: row.listingPrice ?? undefined }
            : {}),
        })),
      });
      toast(successTitle, {
        description: `${result.queuedItems} item(ns) foram colocados na fila. Você poderá acompanhar o progresso na tela de promoções.`,
      });
      await onSuccess(result);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Erro de conexão. Tente novamente.",
      );
    } finally {
      setSaving(false);
    }
  }

  const allPageSelected =
    paginatedRows.length > 0 && selectedPageRows.length === paginatedRows.length;
  const visibleSelectionLabel = usesServerPagingForVisibleRows
    ? `Selecionar ${paginatedRows.length} desta página`
    : `Selecionar todos os ${visibleRows.length} visíveis`;
  const clearVisibleSelectionLabel = usesServerPagingForVisibleRows
    ? "Limpar página"
    : "Limpar visíveis";

  function handlePageChange(nextPage: number) {
    if (usesServerPagingForVisibleRows) {
      onCatalogPageChange?.(nextPage);
    } else {
      setPage(nextPage);
    }
  }

  const composerContent = (
    <>
      {isModalPresentation ? (
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Icon className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <p
                id="promotion-composer-title"
                className="truncate text-sm font-semibold text-foreground"
              >
                {title}
              </p>
              <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                {description}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="Fechar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}

      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col",
          isModalPresentation && "overflow-hidden",
        )}
      >
          <div
            className={cn(
              "space-y-8 px-5 py-5",
              isModalPresentation && "flex-1 overflow-y-auto",
            )}
          >
            <section className="space-y-3">
              <Card
                size="sm"
                className={cn(
                  "ring-1 ring-foreground/5",
                  campaignFieldsReadOnly && "opacity-75",
                )}
              >
                <CardHeader className={composerCardHeaderClassName}>
                  <CardTitle className={composerCardTitleClassName}>
                    Campanha
                  </CardTitle>
                  <CardDescription className={composerCardDescriptionClassName}>
                    {mode === "participate"
                      ? `Período definido pelo ${marketplaceLabel}.`
                      : `Nome e período no ${marketplaceLabel}.`}
                  </CardDescription>
                </CardHeader>
                <CardContent className={composerCardContentClassName}>
                  <div className={composerCardFieldsRowClassName}>
                    <div className={composerCardFieldWideClassName}>
                      <label className="mb-1 block text-xs font-medium text-foreground">
                        Nome da campanha
                      </label>
                      <Input
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Ex.: Semana do frete turbo"
                        disabled={campaignFieldsDisabled}
                        className="h-9 w-full text-sm"
                      />
                    </div>
                    <div className={composerCardFieldClassName}>
                      <label className="mb-1 block text-xs font-medium text-foreground">
                        Início
                      </label>
                      <input
                        type="date"
                        value={startDate}
                        min={today()}
                        onChange={(event) => setStartDate(event.target.value)}
                        disabled={campaignFieldsDisabled}
                        className={composerCardNativeInputClassName}
                      />
                    </div>
                    <div className={composerCardFieldClassName}>
                      <label className="mb-1 block text-xs font-medium text-foreground">
                        Fim
                      </label>
                      <input
                        type="date"
                        value={finishDate}
                        min={startDate || today()}
                        max={maxFinishDate || undefined}
                        onChange={(event) => setFinishDate(event.target.value)}
                        disabled={campaignFieldsDisabled}
                        className={composerCardNativeInputClassName}
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <div className={composerPricingCardsRowClassName}>
              <Card
                size="sm"
                className={cn(
                  composerPricingCardClassName,
                  pricingControlsDisabled && "opacity-75",
                )}
              >
                <CardHeader className={composerCardHeaderClassName}>
                  <CardTitle className={composerCardTitleClassName}>
                    Desconto e margem mínima
                  </CardTitle>
                  <CardDescription className={composerCardDescriptionClassName}>
                    Define o desconto base. A margem mínima pode reduzir esse
                    desconto para proteger lucro.
                  </CardDescription>
                </CardHeader>
                <CardContent className={composerPricingCardContentClassName}>
                  <div className={dashboardFilterSegmentedTrackClassName}>
                    {[6, 10, 15, 20, 25].map((discount) => {
                      const active = Number(bulkDiscountPercent) === discount;
                      return (
                        <button
                          key={discount}
                          type="button"
                          onClick={() => {
                            setBulkDiscountPercent(String(discount));
                            setMarginFeedback(null);
                          }}
                          className={dashboardFilterSegmentClassName(active)}
                        >
                          -{discount}%
                        </button>
                      );
                    })}
                  </div>

                  <div className={composerCardFieldsRowClassName}>
                    <div className={composerCardFieldClassName}>
                      <label className="mb-1 block text-xs font-medium text-foreground">
                        Desconto customizado (%)
                      </label>
                      <input
                        type="number"
                        min={MINIMUM_PROMOTION_DISCOUNT_INPUT_PERCENT}
                        max="99.9"
                        step="0.1"
                        value={bulkDiscountPercent}
                        onChange={(event) => {
                          setBulkDiscountPercent(event.target.value);
                          setMarginFeedback(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            applyPricingRules();
                          }
                        }}
                        disabled={
                          pricingControlsDisabled || !hasSelectedDealPriceEditable
                        }
                        className={composerCardNativeInputClassName}
                        placeholder="Ex.: 12"
                      />
                    </div>

                    <PercentField
                      className={composerCardFieldClassName}
                      label="Margem mínima"
                      value={targetMargin}
                      min="0.1"
                      onChange={(value) => {
                        setTargetMargin(value);
                        setMarginFeedback(null);
                      }}
                      disabled={
                        pricingControlsDisabled || !hasSelectedDealPriceEditable
                      }
                      onEnter={applyPricingRules}
                    />
                  </div>

                  <div className={composerPricingCardFooterClassName}>
                    <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                      Selecione itens na lista para aplicar desconto e margem mínima.
                    </p>

                    <Button
                      type="button"
                      className="w-full shrink-0 gap-1.5 sm:w-auto"
                      onClick={applyPricingRules}
                      disabled={applyPricingRulesDisabled}
                    >
                      <BadgePercent className="h-4 w-4" />
                      Aplicar nos selecionados
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card
                size="sm"
                className={cn(
                  composerPricingCardClassName,
                  pricingControlsDisabled && "opacity-75",
                )}
              >
                <CardHeader className={composerCardHeaderClassName}>
                  <CardTitle className={composerCardTitleClassName}>
                    Preço fixo em massa
                  </CardTitle>
                  <CardDescription className={composerCardDescriptionClassName}>
                    Aplica o mesmo valor preenchido aos itens selecionados.
                  </CardDescription>
                </CardHeader>
                <CardContent className={composerPricingCardContentClassName}>
                  <div className={composerCardFieldsRowClassName}>
                    {canEditListingPrices ? (
                      <MoneyBulkField
                        className={composerCardFieldClassName}
                        label="Preço atual"
                        value={bulkListingPrice}
                        placeholder="Ex.: 99,90"
                        disabled={
                          pricingControlsDisabled || !hasSelectedListingPriceEditable
                        }
                        onChange={(value) => {
                          setBulkListingPrice(value);
                          setFixedPriceFeedback(null);
                        }}
                        onEnter={applyFixedPrices}
                      />
                    ) : null}

                    <MoneyBulkField
                      className={composerCardFieldClassName}
                      label="Preço promocional"
                      value={bulkDealPrice}
                      placeholder="Ex.: 79,90"
                      disabled={
                        pricingControlsDisabled || !hasSelectedDealPriceEditable
                      }
                      onChange={(value) => {
                        setBulkDealPrice(value);
                        setFixedPriceFeedback(null);
                      }}
                      onEnter={applyFixedPrices}
                    />
                  </div>

                  <div className={composerPricingCardFooterClassName}>
                    <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                      Selecione itens na lista para aplicar preços.
                    </p>

                    <Button
                      type="button"
                      className="w-full shrink-0 gap-1.5 sm:w-auto"
                      onClick={applyFixedPrices}
                      disabled={applyFixedPricesDisabled}
                    >
                      <CircleDollarSign className="h-4 w-4" />
                      Aplicar preços nos selecionados
                    </Button>
                  </div>
                </CardContent>
              </Card>
              </div>

              {hasFinancialEstimateGaps ||
              hasMarketplaceLockedSelectedPrices ||
              marginFeedback ||
              fixedPriceFeedback ||
              sellerCampaignRecommendedCount > 0 ? (
                <div className={composerPricingFeedbackClassName}>
                  {hasMarketplaceLockedSelectedPrices ? (
                    <ComposerRuleFeedback
                      tone="warning"
                      message="Itens com preço definido pelo Mercado Livre não permitem alterar preço atual ou promocional pela OrbMetrics. Eles seguem com os valores sugeridos pela campanha."
                    />
                  ) : null}

                  {hasFinancialEstimateGaps ? (
                    <ComposerRuleFeedback
                      tone="warning"
                      message={`${selectedWithoutFinancialEstimate} item(ns) selecionado(s) sem estimativas de taxa/frete. A margem mínima não protege esses itens.`}
                    />
                  ) : null}

                  {marginFeedback ? (
                    <ComposerRuleFeedback
                      message={marginFeedback}
                      tone={marginFeedbackTone}
                    />
                  ) : null}

                  {fixedPriceFeedback ? (
                    <ComposerRuleFeedback
                      message={fixedPriceFeedback}
                      tone={fixedPriceFeedbackTone}
                    />
                  ) : null}

                  {sellerCampaignRecommendedCount > 0 ? (
                    <SellerCampaignComparisonNotice
                      overlapCount={sellerCampaignOverlapCount}
                      recommendedCount={sellerCampaignRecommendedCount}
                      sellerCampaignLabel={sellerCampaignNoticeLabel}
                      marketplaceCampaignName={marketplaceCampaignName}
                      filtered={onlyRecommendedSellerCampaignOverlap}
                      onToggleFilter={() =>
                        setOnlyRecommendedSellerCampaignOverlap(
                          (value) => !value,
                        )
                      }
                    />
                  ) : null}
                </div>
              ) : null}
            </section>

            <section className="space-y-4">
              <ComposerSectionHeader
                title="Itens da campanha"
                description={`${formatCompactNumber(selectedRows.length)} selecionado${selectedRows.length !== 1 ? "s" : ""} · ${formatCompactNumber(totalItems)} listado${totalItems !== 1 ? "s" : ""}`}
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOnlyWithCost((value) => !value)}
                      className={cn(
                        "inline-flex h-7 items-center justify-center w-fit rounded-full border px-3 text-xs font-medium leading-none transition-colors",
                        onlyWithCost
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="inline-flex items-center gap-1.5 leading-none">
                        {onlyWithCost ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                        {onlyWithCost ? "Somente com custo" : "Todos os itens"}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Filtrar produtos com margem negativa ou até ${LOW_MARGIN_FILTER_PERCENT}%`}
                      title={`Mostra produtos com margem negativa ou até ${LOW_MARGIN_FILTER_PERCENT}%.`}
                      onClick={() => setOnlyLowMargin((value) => !value)}
                      className={cn(
                        "inline-flex h-7 items-center justify-center w-fit rounded-full border px-3 text-xs font-medium leading-none transition-colors",
                        onlyLowMargin
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-muted text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span className="inline-flex items-center gap-1.5 leading-none">
                        <TrendingDown className="h-3.5 w-3.5" />
                        Margem baixa
                      </span>
                    </button>
                  </div>
                }
              />

              <ListFiltersRow
                search={{
                  value: search,
                  placeholder: "Buscar por título, SKU ou MLB...",
                  onChange: (value) => {
                    setSearch(value);
                    setMarginFeedback(null);
                  },
                  onClear: () => {
                    setSearch("");
                    setMarginFeedback(null);
                  },
                }}
              />

              <div className="flex flex-col gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={(event) => selectPage(event.target.checked)}
                    disabled={loadingItems || paginatedRows.length === 0}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  Selecionar página atual
                  <span className="text-muted-foreground">
                    ({selectedPageRows.length}/{paginatedRows.length})
                  </span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => selectVisible(true)}
                    disabled={loadingItems || visibleActionRows.length === 0}
                    className="text-xs font-medium text-primary transition-colors hover:text-primary/80 disabled:cursor-not-allowed disabled:text-muted-foreground"
                  >
                    {visibleSelectionLabel}
                  </button>
                  <span className="text-muted-foreground">·</span>
                  <button
                    type="button"
                    onClick={() => selectVisible(false)}
                    disabled={loadingItems || visibleActionRows.length === 0}
                    className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {clearVisibleSelectionLabel}
                  </button>
                </div>
              </div>

              {listingPriceChangeCount > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-3 text-xs text-amber-700 dark:text-amber-300">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Existem {listingPriceChangeCount} produto(s) com preço atual
                    alterado. Ao confirmar a criação da campanha, esses itens
                    terão os preços reais alterados no Mercado Livre antes de
                    entrar na promoção. Essas alterações foram definidas por
                    você nesta tela.
                  </span>
                </div>
              )}

              {!loadingItems && !itemsError && totalItems > 0 && (
                <DashboardPagination
                  page={currentPage}
                  totalPages={totalPages}
                  pageStart={pageStart}
                  pageEnd={pageEnd}
                  total={totalItems}
                  itemLabel="itens"
                  onPage={handlePageChange}
                />
              )}

              {loadingItems ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando itens...
                </div>
              ) : itemsError ? (
                <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-3 text-sm text-destructive">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{itemsError}</span>
                </div>
              ) : visibleRows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border/70 bg-muted/20 px-4 py-10 text-center">
                  <p className="text-sm font-medium text-foreground">
                    {onlyRecommendedSellerCampaignOverlap
                      ? "Nenhum anúncio recomendado encontrado"
                      : onlyLowMargin
                      ? "Nenhum produto com margem baixa encontrado"
                      : "Nenhum item elegível encontrado"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {onlyRecommendedSellerCampaignOverlap
                      ? "Esta campanha não melhora a margem estimada dos anúncios filtrados com os dados atuais."
                      : onlyLowMargin
                      ? `Este filtro mostra produtos com margem negativa ou até ${LOW_MARGIN_FILTER_PERCENT}%. Altere os preços ou remova o filtro para ver mais anúncios.`
                      : "Ajuste a busca ou remova filtros para ver mais anúncios."}
                  </p>
                </div>
              ) : (
                <>
                  <div className="md:hidden">
                    <CompactItems
                      rows={paginatedRows}
                      showPromotionFinancials={showPromotionFinancials}
                      canEditListingPrices={canEditListingPrices}
                      canEditCosts={canEditCosts}
                      costDrafts={costDrafts}
                      costSaveStates={costSaveStates}
                      onToggle={toggleSelect}
                      onUpdateListingPrice={updateListingPrice}
                      onUpdatePrice={updatePrice}
                      onUpdateDiscountPercent={updateDiscountPercent}
                      onUpdateStock={updateStock}
                      onUpdateCostDraft={updateCostDraft}
                      onSaveCost={saveCost}
                      accountTaxRatePercent={accountTaxRatePercent}
                      sellerCampaignComparisons={sellerCampaignComparisons}
                    />
                  </div>
                  <div className="hidden md:block">
                    <ExpandedItems
                      rows={paginatedRows}
                      showPromotionFinancials={showPromotionFinancials}
                      canEditListingPrices={canEditListingPrices}
                      canEditCosts={canEditCosts}
                      costDrafts={costDrafts}
                      costSaveStates={costSaveStates}
                      onToggle={toggleSelect}
                      onUpdateListingPrice={updateListingPrice}
                      onUpdatePrice={updatePrice}
                      onUpdateDiscountPercent={updateDiscountPercent}
                      onUpdateStock={updateStock}
                      onUpdateCostDraft={updateCostDraft}
                      onSaveCost={saveCost}
                      accountTaxRatePercent={accountTaxRatePercent}
                      sellerCampaignComparisons={sellerCampaignComparisons}
                    />
                  </div>
                </>
              )}

              {!loadingItems && !itemsError && totalItems > 0 && (
                <DashboardPagination
                  page={currentPage}
                  totalPages={totalPages}
                  pageStart={pageStart}
                  pageEnd={pageEnd}
                  total={totalItems}
                  itemLabel="itens"
                  onPage={handlePageChange}
                />
              )}
            </section>
          </div>
          <div
            className={cn(
              "shrink-0 space-y-3 border-t border-border bg-card px-5 py-4",
              !isModalPresentation && "sticky bottom-0 z-10",
            )}
          >
            <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div className="text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {selectedRows.length}
                </span>{" "}
                ite{selectedRows.length !== 1 ? "ns" : "m"} selecionado
                {selectedRows.length !== 1 ? "s" : ""}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {estimatedMargin !== null && (
                  <span
                    className={cn(
                      "text-sm font-semibold",
                      marginColor(estimatedMargin),
                    )}
                  >
                    Margem: {estimatedMargin.toFixed(1)}%
                  </span>
                )}
                {projectedProfit !== null && (
                  <span
                    className={cn(
                      "text-sm font-semibold",
                      projectedProfit >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-destructive",
                    )}
                  >
                    Lucro: {formatBRL(projectedProfit)}
                  </span>
                )}
              </div>
            </div>

            {selectedNegativeRealMarginCount > 0 ? (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {selectedNegativeRealMarginCount} item(ns) selecionado(s) têm
                  margem (Est.) negativa. A participação continua liberada.
                </span>
              </div>
            ) : selectedLowRealMarginCount > 0 ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {selectedLowRealMarginCount} item(ns) selecionado(s) têm margem
                  (Est.) até {LOW_MARGIN_FILTER_PERCENT}%.
                </span>
              </div>
            ) : null}

            {saveError && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={onClose}
                disabled={saving}
              >
                Cancelar
              </Button>
              <Button
                className="flex-1 gap-2"
                onClick={handleSubmitRequest}
                disabled={saving || loadingItems || selectedRows.length === 0}
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Icon className="h-4 w-4" />
                )}
                {saving ? "Enviando..." : submitLabel}
              </Button>
            </div>
          </div>
        </div>
    </>
  );

  return (
    <>
      {isModalPresentation ? (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="promotion-composer-title"
            className="relative z-10 flex max-h-[min(95vh,1080px)] w-full max-w-[90rem] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
            initial={{ opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.18 }}
          >
            {composerContent}
          </motion.div>
        </motion.div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm ring-1 ring-foreground/5">
          {composerContent}
        </div>
      )}

      <ConfirmCampaignModal
        open={confirmOpen}
        title={confirmTitle}
        actionLabel={confirmActionLabel}
        loading={saving}
        mode={mode}
        marketplaceLabel={marketplaceLabel}
        campaignName={name.trim()}
        startDate={formatDateLabel(startDate)}
        finishDate={formatDateLabel(finishDate)}
        selectedCount={selectedRows.length}
        averageDiscount={averageDiscount}
        estimatedMargin={estimatedMargin}
        projectedProfit={projectedProfit}
        meliSubsidyAmount={selectedPromotionSummary.meliSubsidyAmount}
        showPromotionFinancials={showPromotionFinancials}
        selectedWithoutCost={selectedWithoutCost}
        selectedWithoutFinancialEstimate={selectedWithoutFinancialEstimate}
        selectedNegativeRealMarginCount={selectedNegativeRealMarginCount}
        selectedLowRealMarginCount={selectedLowRealMarginCount}
        listingPriceChangeCount={listingPriceChangeCount}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleSubmit}
      />
    </>
  );
}

function PercentField({
  className,
  label,
  value,
  min,
  placeholder,
  disabled,
  invalid,
  onChange,
  onEnter,
}: {
  className?: string;
  label: string;
  value: string;
  min: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (value: string) => void;
  onEnter?: () => void;
}) {
  return (
    <div className={className}>
      <label className="mb-1 block text-xs font-medium text-foreground">
        {label}
      </label>
      <div className="relative">
        <input
          type="number"
          min={min}
          max="79.9"
          step="0.1"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onEnter?.();
          }}
          disabled={disabled}
          className={cn(
            "h-9 w-full rounded-lg border bg-background px-3 pr-8 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50",
            invalid ? "border-destructive" : "border-input",
          )}
          placeholder={placeholder}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          %
        </span>
      </div>
    </div>
  );
}

function MoneyBulkField({
  className,
  label,
  value,
  placeholder,
  disabled,
  onChange,
  onEnter,
}: {
  className?: string;
  label: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  onEnter?: () => void;
}) {
  return (
    <div className={className}>
      <label className="mb-1 block text-xs font-medium text-foreground">
        {label}
      </label>
      <div className="relative">
        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          R$
        </span>
        <input
          type="number"
          min="0.01"
          step="0.01"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onEnter?.();
          }}
          disabled={disabled}
          className="h-9 w-full rounded-lg border border-input bg-background pl-8 pr-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
          placeholder={placeholder}
        />
      </div>
    </div>
  );
}

function ReadOnlyPercentField({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div>
      <p className="mb-1 block text-xs font-medium text-foreground">{label}</p>
      <div className="flex h-9 items-center rounded-lg border border-border bg-muted/40 px-3 text-sm font-medium text-foreground">
        {formatPercent(value)}%
      </div>
    </div>
  );
}

function ConfirmCampaignModal({
  open,
  title,
  actionLabel,
  loading,
  mode,
  marketplaceLabel,
  campaignName,
  startDate,
  finishDate,
  selectedCount,
  averageDiscount,
  estimatedMargin,
  projectedProfit,
  meliSubsidyAmount,
  showPromotionFinancials,
  selectedWithoutCost,
  selectedWithoutFinancialEstimate,
  selectedNegativeRealMarginCount,
  selectedLowRealMarginCount,
  listingPriceChangeCount,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  actionLabel: string;
  loading: boolean;
  mode: PromotionComposerMode;
  marketplaceLabel: string;
  campaignName: string;
  startDate: string;
  finishDate: string;
  selectedCount: number;
  averageDiscount: number;
  estimatedMargin: number | null;
  projectedProfit: number | null;
  meliSubsidyAmount: number;
  showPromotionFinancials: boolean;
  selectedWithoutCost: number;
  selectedWithoutFinancialEstimate: number;
  selectedNegativeRealMarginCount: number;
  selectedLowRealMarginCount: number;
  listingPriceChangeCount: number;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;

  const actionText =
    mode === "create"
      ? "criada"
      : mode === "duplicate"
        ? "duplicada"
        : "processada";
  const hasRiskAlert =
    selectedWithoutCost > 0 ||
    selectedWithoutFinancialEstimate > 0 ||
    selectedNegativeRealMarginCount > 0 ||
    selectedLowRealMarginCount > 0;

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={loading ? undefined : onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold text-foreground">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Uma campanha de promoção vai ser {actionText} no{" "}
              <span className="font-medium text-foreground">
                {marketplaceLabel}
              </span>{" "}
              da forma que está nessa tela. Deseja continuar?
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
            <p className="text-sm font-semibold text-foreground">
              {campaignName}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
              <SummaryItem label="Período" value={`${startDate} → ${finishDate}`} />
              <SummaryItem
                label="Itens"
                value={`${selectedCount.toLocaleString("pt-BR")} selecionados`}
              />
              <SummaryItem label="Desconto médio" value={`${averageDiscount}%`} />
              <SummaryItem
                label="Margem (Est.)"
                value={
                  estimatedMargin !== null
                    ? `${estimatedMargin.toFixed(1)}%`
                    : "Incompleta"
                }
              />
              {projectedProfit !== null && (
                <SummaryItem
                  label="Lucro (Est.)"
                  value={formatBRL(projectedProfit)}
                />
              )}
              {showPromotionFinancials ? (
                <>
                  <SummaryItem
                    label="Co-participação"
                    value={formatBRL(meliSubsidyAmount)}
                  />
                </>
              ) : null}
              {listingPriceChangeCount > 0 && (
                <SummaryItem
                  label="Preços alterados"
                  value={`${listingPriceChangeCount.toLocaleString("pt-BR")} anúncio(s)`}
                />
              )}
            </div>
          </div>

          {listingPriceChangeCount > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {listingPriceChangeCount} anúncio(s) terão o preço real alterado por você antes de entrar na campanha.
              </span>
            </div>
          )}

          {hasRiskAlert && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {selectedWithoutCost > 0
                  ? `${selectedWithoutCost} item(ns) selecionado(s) estão sem custo cadastrado.`
                  : selectedWithoutFinancialEstimate > 0
                    ? `${selectedWithoutFinancialEstimate} item(ns) selecionado(s) estão sem estimativas de taxa ou frete.`
                    : selectedNegativeRealMarginCount > 0
                      ? `${selectedNegativeRealMarginCount} item(ns) selecionado(s) têm margem (Est.) negativa.`
                      : `${selectedLowRealMarginCount} item(ns) selecionado(s) têm margem (Est.) até ${LOW_MARGIN_FILTER_PERCENT}%.`}
              </span>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border bg-muted/30 px-6 py-4">
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Não, revisar
          </Button>
          <Button className="gap-2" onClick={onConfirm} disabled={loading}>
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {actionLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 font-semibold text-foreground">{value}</p>
    </div>
  );
}

function MissingEstimateTooltip({
  missingCost,
  missingFinancialEstimate,
  className,
}: {
  missingCost: boolean;
  missingFinancialEstimate: boolean;
  className?: string;
}) {
  const parts: string[] = [];
  if (missingCost) {
    parts.push(
      "Margem e lucro usam custo zero porque este produto não tem custo cadastrado.",
    );
  }
  if (missingFinancialEstimate) {
    parts.push(
      "Taxa e frete dependem da última venda unitária sincronizada deste item. Sem esse histórico, lucro e margem ficam incompletos.",
    );
  }

  const title =
    missingCost && missingFinancialEstimate
      ? "Estimativa incompleta"
      : missingCost
        ? "Custo não cadastrado"
        : "Estimativa indisponível";

  return (
    <MetricTooltip
      title={title}
      description={parts.join(" ")}
      className={cn(
        "h-4 w-4 text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300",
        className,
      )}
    />
  );
}

function FinancialTableValue({
  value,
  detail,
  missing,
  className,
}: {
  value: number | null;
  detail?: string | null;
  missing?: boolean;
  className?: string;
}) {
  if (missing || value === null) {
    return (
      <span
        className={cn(
          "flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300",
          className,
        )}
      >
        Sem histórico
      </span>
    );
  }

  return (
    <span className={cn("text-xs text-muted-foreground", className)}>
      {formatBRL(value)}
      {detail ? (
        <span className="block text-[10px] leading-tight text-muted-foreground/80">
          {detail}
        </span>
      ) : null}
    </span>
  );
}

function CostInput({
  value,
  draft,
  saveState,
  canEdit,
  compact,
  onChange,
  onBlur,
}: {
  value: number | null;
  draft?: string;
  saveState: CostSaveState;
  canEdit: boolean;
  compact?: boolean;
  onChange: (value: string) => void;
  onBlur: (value: string) => void;
}) {
  const costValue = draft ?? formatCostInput(value);
  const costWidth = Math.max(8, costValue.length + 2);

  if (!canEdit) {
    return (
      <span className="text-xs text-muted-foreground">
        {value !== null ? formatBRL(value) : "Sem custo"}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1">
      <span className="shrink-0 text-xs text-muted-foreground">R$</span>
      <input
        type="text"
        inputMode="decimal"
        value={costValue}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => onBlur(event.target.value)}
        placeholder="—"
        style={compact ? { width: `${costWidth}ch` } : undefined}
        className={cn(
          "rounded-md border border-transparent bg-transparent px-2 text-left transition-colors hover:border-border focus:border-ring focus:bg-background focus:outline-none",
          compact ? "py-1 text-xs" : "w-full py-1.5 text-sm",
        )}
      />
      <span className="flex h-3 w-3 shrink-0 items-center justify-center">
        <CostSaveIndicator state={saveState} />
      </span>
    </div>
  );
}

function CompactItems({
  rows,
  showPromotionFinancials,
  canEditListingPrices,
  canEditCosts,
  costDrafts,
  costSaveStates,
  onToggle,
  onUpdateListingPrice,
  onUpdatePrice,
  onUpdateDiscountPercent,
  onUpdateStock,
  onUpdateCostDraft,
  onSaveCost,
  accountTaxRatePercent,
  sellerCampaignComparisons,
}: {
  rows: PromotionComposerItem[];
  showPromotionFinancials: boolean;
  canEditListingPrices: boolean;
  canEditCosts: boolean;
  costDrafts: Record<string, string>;
  costSaveStates: Record<string, CostSaveState>;
  onToggle: (mlItemId: string) => void;
  onUpdateListingPrice: (mlItemId: string, value: string) => void;
  onUpdatePrice: (mlItemId: string, value: string) => void;
  onUpdateDiscountPercent: (mlItemId: string, value: string) => void;
  onUpdateStock: (mlItemId: string, value: string) => void;
  onUpdateCostDraft: (mlItemId: string, value: string) => void;
  onSaveCost: (mlItemId: string, value: string) => void;
  accountTaxRatePercent: number;
  sellerCampaignComparisons: Map<string, SellerCampaignMarginComparison>;
}) {
  return (
    <div className="space-y-2">
      {rows.map((row) => {
        const preview = calculatePromotionProfitPreview(
          row.dealPrice,
          row.cost,
          accountTaxRatePercent,
          row.estimatedMarketplaceFeeRatePercent,
          row.estimatedShippingCost,
          promotionPreviewOptions(row),
        );
        const {
          profitAmount,
          marginPercent,
          marketplaceFeeAmount,
          shippingCost,
          accountTaxAmount,
          missingCost,
          missingMarketplaceFeeEstimate,
          missingShippingEstimate,
          missingFinancialEstimate,
        } = preview;
        const basePrice = listingBasePrice(row);
        const discountPercent = calculateDiscountPercent(
          basePrice,
          row.dealPrice,
        );
        const listingBlockReason = canEditListingPrices
          ? listingPriceBlockReason(row)
          : null;
        const sellerCampaignComparison =
          sellerCampaignComparisons.get(row.mlItemId) ?? null;

        return (
          <div
            key={row.mlItemId}
            className={cn(
              "rounded-xl border p-3 transition-colors",
              row.selected
                ? "border-border/80 bg-card ring-1 ring-foreground/5"
                : "border-border/40 bg-muted/30",
            )}
          >
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={row.selected}
                onChange={() => onToggle(row.mlItemId)}
                className="mt-1 h-4 w-4 rounded border-input accent-primary"
              />

              <ProductThumbnail
                src={row.thumbnail}
                alt={row.title}
                size={48}
                className="h-12 w-12 rounded-lg"
                imageClassName="object-contain"
              />

              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                      {row.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {row.mlItemId}
                      {row.sku ? ` • SKU ${row.sku}` : ""}
                    </p>
                  </div>
                  {(row.soldQty != null || row.availableQty != null) && (
                    <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground sm:text-right">
                      <div>
                        <p className="font-medium text-foreground">
                          {formatCompactNumber(row.soldQty ?? 0)}
                        </p>
                        <p>vendidos</p>
                      </div>
                      <div>
                        <p className="font-medium text-foreground">
                          {formatCompactNumber(row.availableQty ?? 0)}
                        </p>
                        <p>disponíveis</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {!canEditListingPrices ? (
                      <span className="rounded-full bg-muted px-2 py-1 text-muted-foreground">
                        Preço atual {formatBRL(row.originalPrice)}
                      </span>
                    ) : null}
                    {canEditCosts ? (
                      <span className="rounded-lg border border-border/60 bg-background/70 px-2 py-1">
                        <CostInput
                          value={row.cost}
                          draft={costDrafts[row.mlItemId]}
                          saveState={costSaveStates[row.mlItemId] ?? "idle"}
                          canEdit={canEditCosts}
                          onChange={(value) =>
                            onUpdateCostDraft(row.mlItemId, value)
                          }
                          onBlur={(value) => onSaveCost(row.mlItemId, value)}
                        />
                      </span>
                    ) : row.cost !== null ? (
                      <span className="rounded-full bg-muted px-2 py-1 text-muted-foreground">
                        Custo {formatBRL(row.cost)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-1 text-amber-700 dark:text-amber-300">
                        Sem custo
                      </span>
                    )}
                    {row.stockRequired && (
                      <span className="rounded-full bg-orange-500/10 px-2 py-1 font-medium text-orange-700 dark:text-orange-300">
                        Estoque reservado
                      </span>
                    )}
                  </div>

                  <div className="grid gap-2">
                    {canEditListingPrices ? (
                      <ListingPriceInput
                        value={basePrice}
                        originalPrice={row.originalPrice}
                        changed={hasListingPriceChange(row)}
                        disabled={!row.selected || Boolean(listingBlockReason)}
                        reason={listingBlockReason}
                        onChange={(value) =>
                          onUpdateListingPrice(row.mlItemId, value)
                        }
                      />
                    ) : null}
                    {row.dealPriceReadOnly ? (
                      <LockedPromotionPrice
                        value={row.dealPrice}
                        discountPercent={discountPercent}
                      />
                    ) : row.dealPriceRequired !== false ? (
                      <PriceInput
                        value={row.dealPrice}
                        max={getMaximumPromotionDealPrice(basePrice)}
                        discountPercent={discountPercent}
                        disabled={!row.selected}
                        onChange={(value) => onUpdatePrice(row.mlItemId, value)}
                        onDiscountChange={(value) =>
                          onUpdateDiscountPercent(row.mlItemId, value)
                        }
                      />
                    ) : null}
                    {row.stockRequired ? (
                      <StockInput
                        value={row.stock ?? row.stockMin ?? 1}
                        min={row.stockMin ?? 1}
                        max={row.stockMax ?? undefined}
                        disabled={!row.selected}
                        onChange={(value) => onUpdateStock(row.mlItemId, value)}
                      />
                    ) : null}
                  </div>
                </div>

                {showPromotionFinancials ? (
                  <div className="grid grid-cols-2 gap-2">
                    <CompactFinancialMetric
                      label="Co-participação"
                      value={preview.meliSubsidyAmount ?? 0}
                      detail={
                        row.meliPercent !== null &&
                        row.meliPercent !== undefined
                          ? `${formatPercent(row.meliPercent)}%`
                          : null
                      }
                    />
                    <CompactFinancialMetric
                      label="Taxa (Est.)"
                      value={marketplaceFeeAmount}
                      detail={
                        row.estimatedMarketplaceFeeRatePercent !== null
                          ? `${formatPercent(row.estimatedMarketplaceFeeRatePercent)}%`
                          : null
                      }
                      missing={missingMarketplaceFeeEstimate}
                    />
                    <CompactFinancialMetric
                      label="Frete (Est.)"
                      value={shippingCost}
                      missing={missingShippingEstimate}
                    />
                    <CompactFinancialMetric
                      label="Imposto"
                      value={accountTaxAmount}
                      detail={`${formatPercent(accountTaxRatePercent)}%`}
                    />
                  </div>
                ) : null}
                <MarginLine
                  profitAmount={profitAmount}
                  marginPercent={marginPercent}
                  missingCost={missingCost}
                  missingFinancialEstimate={missingFinancialEstimate}
                  sellerComparison={sellerCampaignComparison}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CompactFinancialMetric({
  label,
  value,
  detail,
  missing = false,
}: {
  label: string;
  value: number | null;
  detail?: string | null;
  missing?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "mt-0.5 text-xs font-semibold",
          missing || value === null
            ? "text-amber-700 dark:text-amber-300"
            : "text-foreground",
        )}
      >
        {missing || value === null ? "Sem histórico" : formatBRL(value)}
        {!missing && value !== null && detail ? (
          <span className="ml-1 font-normal text-muted-foreground">
            · {detail}
          </span>
        ) : null}
      </p>
    </div>
  );
}

function SellerCampaignProfitHint({
  comparison,
}: {
  comparison?: SellerCampaignMarginComparison | null;
}) {
  if (!comparison?.recommended || comparison.marginDeltaPercent === null) {
    return null;
  }

  const sellerCampaignName =
    comparison.bestCampaign?.name ?? "campanha do vendedor";
  const profitLabel =
    comparison.bestSellerProfitAmount !== null
      ? formatBRL(comparison.bestSellerProfitAmount)
      : "—";
  const marginLabel = `${formatPercent(comparison.bestSellerMarginPercent ?? 0)}%`;
  const multiCampaignSuffix =
    comparison.participationCount > 1
      ? ` (melhor entre ${comparison.participationCount})`
      : "";
  const campaignLine = `vs ${sellerCampaignName}${multiCampaignSuffix}`;
  const title =
    comparison.participationCount > 1
      ? `${campaignLine} — comparado com a melhor entre ${formatCountLabel(
          comparison.participationCount,
          "campanha sua",
          "campanhas suas",
        )}`
      : campaignLine;

  return (
    <span
      title={title}
      className="block text-[10px] leading-tight text-muted-foreground"
    >
      <span className="block line-clamp-2 break-words">
        {campaignLine}
      </span>
      <span className="block whitespace-nowrap tabular-nums">
        {profitLabel} · {marginLabel}
      </span>
    </span>
  );
}

function ExpandedItems({
  rows,
  showPromotionFinancials,
  canEditListingPrices,
  canEditCosts,
  costDrafts,
  costSaveStates,
  onToggle,
  onUpdateListingPrice,
  onUpdatePrice,
  onUpdateDiscountPercent,
  onUpdateStock,
  onUpdateCostDraft,
  onSaveCost,
  accountTaxRatePercent,
  sellerCampaignComparisons,
}: {
  rows: PromotionComposerItem[];
  showPromotionFinancials: boolean;
  canEditListingPrices: boolean;
  canEditCosts: boolean;
  costDrafts: Record<string, string>;
  costSaveStates: Record<string, CostSaveState>;
  onToggle: (mlItemId: string) => void;
  onUpdateListingPrice: (mlItemId: string, value: string) => void;
  onUpdatePrice: (mlItemId: string, value: string) => void;
  onUpdateDiscountPercent: (mlItemId: string, value: string) => void;
  onUpdateStock: (mlItemId: string, value: string) => void;
  onUpdateCostDraft: (mlItemId: string, value: string) => void;
  onSaveCost: (mlItemId: string, value: string) => void;
  accountTaxRatePercent: number;
  sellerCampaignComparisons: Map<string, SellerCampaignMarginComparison>;
}) {
  const hasStockColumn = rows.some((row) => row.stockRequired);
  const gridClassName = showPromotionFinancials
    ? hasStockColumn
      ? canEditListingPrices
        ? "grid-cols-[40px_minmax(230px,1.5fr)_120px_105px_minmax(195px,max-content)_95px_130px_120px_110px_105px_minmax(145px,180px)]"
        : "grid-cols-[40px_minmax(230px,1.5fr)_105px_105px_minmax(195px,max-content)_95px_130px_120px_110px_105px_minmax(145px,180px)]"
      : canEditListingPrices
        ? "grid-cols-[40px_minmax(240px,1.5fr)_120px_105px_minmax(195px,max-content)_130px_120px_110px_105px_minmax(145px,180px)]"
        : "grid-cols-[40px_minmax(240px,1.5fr)_105px_105px_minmax(195px,max-content)_130px_120px_110px_105px_minmax(145px,180px)]"
    : hasStockColumn
      ? canEditListingPrices
        ? "grid-cols-[40px_minmax(240px,1.5fr)_120px_105px_minmax(195px,max-content)_95px_125px_120px_105px_minmax(145px,180px)]"
        : "grid-cols-[40px_minmax(240px,1.5fr)_105px_105px_minmax(195px,max-content)_95px_125px_120px_105px_minmax(145px,180px)]"
      : canEditListingPrices
        ? "grid-cols-[40px_minmax(260px,1.5fr)_120px_110px_minmax(195px,max-content)_125px_120px_105px_minmax(145px,180px)]"
        : "grid-cols-[40px_minmax(260px,1.5fr)_105px_110px_minmax(195px,max-content)_125px_120px_105px_minmax(145px,180px)]";
  const minWidthClassName = hasStockColumn
    ? showPromotionFinancials
      ? "min-w-[1460px]"
      : "min-w-[1360px]"
    : showPromotionFinancials
      ? "min-w-[1360px]"
      : "min-w-[1260px]";

  return (
    <div className="overflow-x-auto rounded-xl border border-border/60">
      <div className={minWidthClassName}>
        <div
          className={cn(
            "grid border-b border-border/60 bg-muted/30 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground",
            gridClassName,
          )}
        >
          <span />
          <span>Produto</span>
          <span>Preço atual</span>
          <span>Custo</span>
          <span>Preço promo</span>
          {hasStockColumn ? <span>Estoque</span> : null}
          {showPromotionFinancials ? (
            <TableHeaderMetric
              label="Co-participação"
              title="Co-participação do Mercado Livre"
              description="Parcela do desconto financiada pelo Mercado Livre no cenário promocional."
              className="pl-5"
            />
          ) : null}
          <TableHeaderMetric
            label="Taxa (Est.)"
            title="Taxa promocional (Est.)"
            description="Taxa projetada pela OrbMetrics para o preço promocional."
            className={!showPromotionFinancials ? "pl-5" : undefined}
          />
          <TableHeaderMetric
            label="Frete (Est.)"
            title="Frete promocional (Est.)"
            description="Custo de frete projetado pela OrbMetrics para o cenário promocional."
          />
          <TableHeaderMetric
            label="Imposto"
            title="Imposto promocional"
            description="Imposto calculado sobre o preço promocional usando a alíquota configurada para a conta."
            formula={`Preço promo × ${formatPercent(accountTaxRatePercent)}%`}
          />
          <TableHeaderMetric
            label="Lucro"
            title="Lucro com promoção"
            description="Lucro líquido projetado para o preço promocional, incluindo a co-participação do Mercado Livre."
            formula="Preço promo + co-participação − taxa − frete − imposto − custo"
          />
        </div>
        <div className="divide-y divide-border/50">
          {rows.map((row) => {
            const preview = calculatePromotionProfitPreview(
              row.dealPrice,
              row.cost,
              accountTaxRatePercent,
              row.estimatedMarketplaceFeeRatePercent,
              row.estimatedShippingCost,
              promotionPreviewOptions(row),
            );
            const {
              marketplaceFeeAmount,
              shippingCost,
              accountTaxAmount,
              missingMarketplaceFeeEstimate,
              missingShippingEstimate,
            } = preview;
            const basePrice = listingBasePrice(row);
            const discountPercent = calculateDiscountPercent(
              basePrice,
              row.dealPrice,
            );
            const listingBlockReason = canEditListingPrices
              ? listingPriceBlockReason(row)
              : null;
            const sellerCampaignComparison =
              sellerCampaignComparisons.get(row.mlItemId) ?? null;

            return (
              <div
                key={row.mlItemId}
                className={cn(
                  "grid items-start gap-0 px-3 py-2 text-sm",
                  gridClassName,
                  row.selected ? "bg-card" : "bg-muted/20 opacity-65",
                )}
              >
                  <input
                    type="checkbox"
                    checked={row.selected}
                    onChange={() => onToggle(row.mlItemId)}
                    className="h-4 w-4 rounded border-input accent-primary"
                  />
                  <div className="flex min-w-0 items-center gap-2 pr-3">
                    <ProductThumbnail
                      src={row.thumbnail}
                      alt={row.title}
                      size={36}
                      className="h-9 w-9 rounded"
                      imageClassName="object-contain"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">
                        {row.title}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {row.mlItemId}
                        {row.sku ? ` • ${row.sku}` : ""}
                      </p>
                    </div>
                  </div>
                {canEditListingPrices ? (
                  <div className="w-28 space-y-1">
                    <ListingPriceInput
                      value={basePrice}
                      originalPrice={row.originalPrice}
                      changed={hasListingPriceChange(row)}
                      disabled={!row.selected || Boolean(listingBlockReason)}
                      reason={listingBlockReason}
                      onChange={(value) =>
                        onUpdateListingPrice(row.mlItemId, value)
                      }
                      compact
                    />
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {formatBRL(row.originalPrice)}
                  </span>
                )}
                <div className="w-24">
                  <CostInput
                    value={row.cost}
                    draft={costDrafts[row.mlItemId]}
                    saveState={costSaveStates[row.mlItemId] ?? "idle"}
                    canEdit={canEditCosts}
                    onChange={(value) =>
                      onUpdateCostDraft(row.mlItemId, value)
                    }
                    onBlur={(value) => onSaveCost(row.mlItemId, value)}
                    compact
                  />
                </div>
                {row.dealPriceReadOnly ? (
                  <LockedPromotionPrice
                    value={row.dealPrice}
                    discountPercent={discountPercent}
                    compact
                  />
                ) : row.dealPriceRequired !== false ? (
                  <PriceInput
                    value={row.dealPrice}
                    max={getMaximumPromotionDealPrice(basePrice)}
                    discountPercent={discountPercent}
                    disabled={!row.selected}
                    onChange={(value) => onUpdatePrice(row.mlItemId, value)}
                    onDiscountChange={(value) =>
                      onUpdateDiscountPercent(row.mlItemId, value)
                    }
                    compact
                  />
                ) : (
                  <span className="text-xs text-muted-foreground/60">—</span>
                )}
                {hasStockColumn ? (
                  row.stockRequired ? (
                    <div className="w-24">
                      <StockInput
                        value={row.stock ?? row.stockMin ?? 1}
                        min={row.stockMin ?? 1}
                        max={row.stockMax ?? undefined}
                        disabled={!row.selected}
                        onChange={(value) => onUpdateStock(row.mlItemId, value)}
                        compact
                      />
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground/60">—</span>
                  )
                ) : null}
                {showPromotionFinancials ? (
                  <FinancialTableValue
                    value={preview.meliSubsidyAmount ?? 0}
                    className="pl-5"
                    detail={
                      row.meliPercent !== null &&
                      row.meliPercent !== undefined
                        ? `${formatPercent(row.meliPercent)}%`
                        : null
                    }
                  />
                ) : null}
                <FinancialTableValue
                  value={marketplaceFeeAmount}
                  className={!showPromotionFinancials ? "pl-5" : undefined}
                  missing={missingMarketplaceFeeEstimate}
                  detail={
                    row.estimatedMarketplaceFeeRatePercent !== null
                      ? `${formatPercent(row.estimatedMarketplaceFeeRatePercent)}%`
                      : null
                  }
                />
                <FinancialTableValue
                  value={shippingCost}
                  missing={missingShippingEstimate}
                />
                <FinancialTableValue
                  value={accountTaxAmount}
                  detail={`${formatPercent(accountTaxRatePercent)}%`}
                />
                <ProfitTableValue
                  preview={preview}
                  sellerComparison={sellerCampaignComparison}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function TableHeaderMetric({
  label,
  title,
  description,
  formula,
  className,
}: {
  label: string;
  title: string;
  description: string;
  formula?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-1", className)}>
      <span>{label}</span>
      <MetricTooltip
        title={title}
        description={description}
        formula={formula}
        className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground [&_svg]:h-3 [&_svg]:w-3"
      />
    </div>
  );
}

function ProfitTableValue({
  preview,
  sellerComparison,
}: {
  preview: PromotionProfitPreview | null;
  sellerComparison?: SellerCampaignMarginComparison | null;
}) {
  const profit = preview?.profitAmount ?? null;
  const margin = preview?.marginPercent ?? null;
  return (
    <div className="flex min-w-0 max-w-full flex-col items-start gap-0.5">
      <div className="flex items-center gap-1">
        <span
          className={cn(
            "whitespace-nowrap text-xs font-semibold",
            profit === null
              ? "text-muted-foreground"
              : profit >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-destructive",
          )}
        >
          {profit !== null
            ? `${formatBRL(profit)}${margin !== null ? ` · ${margin.toFixed(1)}%` : ""}`
            : "—"}
        </span>
        {preview && (preview.missingCost || preview.missingFinancialEstimate) ? (
          <MissingEstimateTooltip
            missingCost={preview.missingCost}
            missingFinancialEstimate={preview.missingFinancialEstimate}
          />
        ) : null}
      </div>
      <SellerCampaignProfitHint comparison={sellerComparison} />
    </div>
  );
}

function ListingPriceInput({
  value,
  originalPrice,
  changed,
  disabled,
  reason,
  compact,
  onChange,
}: {
  value: number;
  originalPrice: number;
  changed: boolean;
  disabled: boolean;
  reason?: string | null;
  compact?: boolean;
  onChange: (value: string) => void;
}) {
  const hasInlineTooltip = Boolean(reason) || (changed && compact);

  return (
    <div className="space-y-1">
      {!compact && (
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <span>Preço atual</span>
          {changed ? (
            <ListingPriceChangeTooltip
              originalPrice={originalPrice}
              requestedPrice={value}
            />
          ) : null}
        </div>
      )}
      <div className="relative">
        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
          R$
        </span>
        <input
          type="number"
          step="0.01"
          min="0.01"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          className={cn(
            "w-full rounded-lg border border-input bg-background pl-8 text-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50",
            hasInlineTooltip ? "pr-8" : "pr-2",
            compact ? "h-8 text-xs" : "h-9 text-sm",
          )}
        />
        {reason ? (
          <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
            <ListingPriceBlockTooltip reason={reason} />
          </span>
        ) : changed && compact ? (
          <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
            <ListingPriceChangeTooltip
              originalPrice={originalPrice}
              requestedPrice={value}
            />
          </span>
        ) : null}
      </div>
      {!reason && !compact ? (
        <p className="text-[10px] text-muted-foreground">
          Edite somente se você quiser alterar o preço real do anúncio.
        </p>
      ) : null}
    </div>
  );
}

function LockedPromotionPrice({
  value,
  discountPercent,
  compact,
}: {
  value: number;
  discountPercent: number | null;
  compact?: boolean;
}) {
  return (
    <div className={cn("space-y-1", compact && "w-40")}>
      {!compact ? (
        <p className="text-[11px] font-medium text-muted-foreground">
          Preço promocional
        </p>
      ) : null}
      <div
        className={cn(
          "flex items-center gap-1.5 text-primary",
          compact ? "h-8 text-xs" : "h-9 text-sm",
        )}
      >
        <span className="whitespace-nowrap font-semibold">
          {formatBRL(value)}
        </span>
        {discountPercent !== null ? (
          <span className="whitespace-nowrap font-semibold">
            · -{formatPercent(discountPercent)}%
          </span>
        ) : null}
      </div>
      {!compact ? (
        <p className="text-[10px] text-muted-foreground">
          Definido pelo Mercado Livre
        </p>
      ) : null}
    </div>
  );
}

function ListingPriceChangeTooltip({
  originalPrice,
  requestedPrice,
}: {
  originalPrice: number;
  requestedPrice: number;
}) {
  return (
    <MetricTooltip
      title="Preço real alterado"
      description={`Você alterou o preço atual deste anúncio de ${formatBRL(originalPrice)} para ${formatBRL(requestedPrice)}. Ao confirmar a campanha, a OrbMetrics atualizará esse preço real no Mercado Livre antes de inserir o item na promoção.`}
      className="h-4 w-4 text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
    />
  );
}

function ListingPriceBlockTooltip({ reason }: { reason: string }) {
  return (
    <MetricTooltip
      title={reason}
      description={listingPriceBlockDescription(reason)}
      className="h-4 w-4 text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
    />
  );
}

function PriceInput({
  value,
  max,
  discountPercent,
  disabled,
  compact,
  onChange,
  onDiscountChange,
}: {
  value: number;
  max?: number | null;
  discountPercent: number | null;
  disabled: boolean;
  compact?: boolean;
  onChange: (value: string) => void;
  onDiscountChange: (value: string) => void;
}) {
  const [discountDraft, setDiscountDraft] = useState(
    formatConfigNumber(discountPercent),
  );

  useEffect(() => {
    setDiscountDraft(formatConfigNumber(discountPercent));
  }, [discountPercent]);

  function commitDiscount() {
    const parsed = parsePositiveNumber(discountDraft);
    if (
      parsed === null ||
      parsed <= MINIMUM_PROMOTION_DISCOUNT_PERCENT ||
      parsed >= 100
    ) {
      setDiscountDraft(formatConfigNumber(discountPercent));
      return;
    }
    onDiscountChange(discountDraft);
  }

  return (
    <div className="space-y-1">
      {!compact && (
        <label className="block text-[11px] font-medium text-muted-foreground">
          Preço promocional
        </label>
      )}
      <div className="flex items-center gap-1.5">
        <div className={cn(compact ? "w-28 shrink-0" : "min-w-0 flex-1")}>
          <div className="relative">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-primary">
              R$
            </span>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={max ?? undefined}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              disabled={disabled}
              className={cn(
                "w-full rounded-lg border border-input bg-background pl-8 pr-2 font-semibold text-primary focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50",
                compact ? "h-8 text-xs" : "h-9 text-sm",
              )}
            />
          </div>
        </div>
        <div className="relative w-[4.75rem] shrink-0">
          <input
            type="text"
            inputMode="decimal"
            value={discountDraft}
            onChange={(event) => setDiscountDraft(event.target.value)}
            onBlur={commitDiscount}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.currentTarget.blur();
              }
            }}
            disabled={disabled}
            aria-label="Percentual de desconto"
            className={cn(
              "w-full rounded-lg border border-input bg-background pl-2 pr-6 font-semibold text-primary focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50",
              compact ? "h-8 text-xs" : "h-9 text-sm",
            )}
          />
          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs font-semibold text-primary">
            %
          </span>
        </div>
      </div>
      {!compact && max !== null && max !== undefined ? (
        <p className="text-[10px] text-muted-foreground">
          Máximo aceito: {formatBRL(max)}
        </p>
      ) : null}
    </div>
  );
}

function StockInput({
  value,
  min,
  max,
  disabled,
  compact,
  onChange,
}: {
  value: number;
  min: number;
  max?: number;
  disabled: boolean;
  compact?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1">
      {!compact && (
        <label className="block text-[11px] font-medium text-muted-foreground">
          Estoque da oferta
        </label>
      )}
      <input
        type="number"
        step="1"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={cn(
          "w-full rounded-lg border border-input bg-background px-2 text-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50",
          compact ? "h-8 text-xs" : "h-9 text-sm",
        )}
      />
    </div>
  );
}

function MarginLine({
  profitAmount,
  marginPercent,
  missingCost,
  missingFinancialEstimate,
  sellerComparison,
}: {
  profitAmount: number | null;
  marginPercent: number | null;
  missingCost: boolean;
  missingFinancialEstimate: boolean;
  sellerComparison?: SellerCampaignMarginComparison | null;
}) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
      {profitAmount !== null && profitAmount >= 0 ? (
        <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
      ) : (
        <TrendingDown className="h-3.5 w-3.5 text-destructive" />
      )}
      <span className={cn("font-medium", marginColor(marginPercent))}>
        {profitAmount !== null
          ? `${formatBRL(profitAmount)} de lucro (Est.)`
          : "Lucro incompleto"}
      </span>
      <span className="text-muted-foreground">
        {marginPercent !== null
          ? `${marginPercent.toFixed(1)}% de margem (Est.)`
          : "Margem indisponível"}
      </span>
      {profitAmount !== null && profitAmount < 0 ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 font-medium text-destructive">
          <AlertCircle className="h-3 w-3" />
          Margem negativa
        </span>
      ) : marginPercent !== null && marginPercent <= LOW_MARGIN_FILTER_PERCENT ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300">
          <AlertCircle className="h-3 w-3" />
          Margem baixa
        </span>
      ) : null}
      {(missingCost || missingFinancialEstimate) && (
        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
          {missingCost && missingFinancialEstimate
            ? "Sem custo e sem taxa/frete"
            : missingCost
              ? "Sem custo cadastrado"
              : "Sem estimativas de taxa/frete"}
          <MissingEstimateTooltip
            missingCost={missingCost}
            missingFinancialEstimate={missingFinancialEstimate}
          />
        </span>
      )}
      </div>
      <SellerCampaignProfitHint comparison={sellerComparison} />
    </div>
  );
}

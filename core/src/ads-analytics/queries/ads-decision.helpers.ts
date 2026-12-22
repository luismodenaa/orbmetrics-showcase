import type { AdsAccountGoalRow, AdsCampaignGoalRow } from "../../ads-goals/interfaces/i-ads-goal.repository";
import { Marketplace } from "@prisma/client";
import type {
  AdsCampaignDecisionSummary,
  AdsDataQuality,
  AdsDecisionBucket,
  AdsDiagnosticInsight,
  AdsEffectiveTargets,
  AdsGoalSource,
  AdsGoalStatus,
  AdsOrbScoreSummary,
  CampaignHealth,
} from "../interfaces/i-ads.service";

export const MIN_SCALE_SPEND = 50;
export const MIN_SCALE_CLICKS = 20;
export const MIN_SCALE_UNITS = 1;
export const MIN_SCALE_NET_MARGIN_PERCENT = 1;

export type AdsDecisionEntityKind = "campaign" | "item";

export interface AdsDecisionInput {
  marketplace?: Marketplace;
  status: string | null | undefined;
  adSpend: number;
  totalAmount: number;
  organicUnitsAmount: number;
  clicks: number;
  unitsQuantity: number;
  saleDays: number;
  effectiveTargets: AdsEffectiveTargets;
  activeSpendMedian: number;
  requiredSaleDays: number;
  entityKind: AdsDecisionEntityKind;
  netProfit?: number | null;
  netMargin?: number | null;
}

export interface AdsDecisionResult {
  status: string;
  acos: number;
  roas: number;
  health: CampaignHealth;
  effectiveTargets: AdsEffectiveTargets;
  goalStatus: AdsGoalStatus;
  decisionBucket: AdsDecisionBucket;
  priorityScore: number;
  goalDeviationPercent: number;
  saleDays: number;
  spendWithoutRevenue: number;
  dataQuality: AdsDataQuality;
  recommendation: string;
  isReadyToScale: boolean;
  isSubinvested: boolean;
  potentialSavings: number;
}

export function buildAdsDecision(input: AdsDecisionInput): AdsDecisionResult {
  const status = normalizeStatus(input.status);
  const paused = isPausedStatus(status);
  const acos =
    input.totalAmount > 0
      ? (input.adSpend / input.totalAmount) * 100
      : input.adSpend > 0
        ? 100
        : 0;
  const roas = input.adSpend > 0 ? input.totalAmount / input.adSpend : 0;
  const hasGoal =
    input.effectiveTargets.acosTarget !== null ||
    input.effectiveTargets.roasTarget !== null;
  const relatedRevenue = input.totalAmount + input.organicUnitsAmount;
  const spendWithoutRevenue =
    input.adSpend > 0 && relatedRevenue <= 0 ? input.adSpend : 0;
  const enoughData =
    input.adSpend >= MIN_SCALE_SPEND &&
    input.clicks >= MIN_SCALE_CLICKS &&
    input.unitsQuantity >= MIN_SCALE_UNITS;
  const mediaGoalStatus = resolveGoalStatus({
    acos,
    roas,
    hasGoal,
    spendWithoutRevenue,
    targets: input.effectiveTargets,
  });
  const dataQuality = resolveDataQuality({
    hasGoal,
    spendWithoutRevenue,
    enoughData,
  });
  const goalDeviationPercent = resolveGoalDeviation({
    acos,
    roas,
    spendWithoutRevenue,
    targets: input.effectiveTargets,
  });
  const entityNetProfit =
    typeof input.netProfit === "number" ? input.netProfit : null;
  const entityNetMargin =
    typeof input.netMargin === "number" ? input.netMargin : null;
  const hasCampaignFinancials =
    input.entityKind === "campaign" &&
    entityNetProfit !== null &&
    entityNetMargin !== null;
  const profitabilityUnavailable =
    input.entityKind === "campaign" && !hasCampaignFinancials;
  const profitabilityBlocked =
    (entityNetProfit !== null && entityNetProfit < 0) ||
    (entityNetMargin !== null && entityNetMargin <= 0);
  const profitabilityPositive =
    entityNetProfit !== null &&
    entityNetMargin !== null &&
    entityNetProfit > 0 &&
    entityNetMargin > 0;
  const meetsAcosTarget =
    input.effectiveTargets.acosTarget !== null &&
    acos <= input.effectiveTargets.acosTarget;
  const meetsRoasTarget =
    input.effectiveTargets.roasTarget !== null &&
    roas >= input.effectiveTargets.roasTarget;
  const hasMixedShopeeGoalSignals =
    input.marketplace === Marketplace.SHOPEE &&
    input.effectiveTargets.acosTarget !== null &&
    input.effectiveTargets.roasTarget !== null &&
    meetsAcosTarget !== meetsRoasTarget;
  const profitabilityAllowsGrowth =
    input.entityKind !== "campaign" ||
    (hasCampaignFinancials &&
      entityNetProfit > 0 &&
      entityNetMargin > MIN_SCALE_NET_MARGIN_PERCENT);
  const goalStatus = profitabilityBlocked ? "outside" : mediaGoalStatus;
  const active = !paused;
  const isReadyToScale =
    active &&
    goalStatus === "inside" &&
    profitabilityAllowsGrowth &&
    enoughData &&
    input.saleDays >= input.requiredSaleDays &&
    spendWithoutRevenue === 0;
  const isSubinvested =
    active &&
    goalStatus === "inside" &&
    profitabilityAllowsGrowth &&
    input.totalAmount > 0 &&
    input.adSpend > 0 &&
    input.adSpend < input.activeSpendMedian &&
    isHighlyEfficient({ acos, roas, targets: input.effectiveTargets });
  const potentialSavings = resolvePotentialSavings({
    adSpend: input.adSpend,
    totalAmount: input.totalAmount,
    spendWithoutRevenue,
    goalStatus,
    targets: input.effectiveTargets,
  });
  const decisionBucket = resolveDecisionBucket({
    paused,
    goalStatus,
    isReadyToScale,
    isSubinvested,
  });

  return {
    status,
    acos,
    roas,
    health: profitabilityBlocked
      ? "critical"
      : goalStatus === "outside" &&
          input.marketplace === Marketplace.SHOPEE &&
          (profitabilityPositive || hasMixedShopeeGoalSignals)
        ? "warning"
        : resolveHealth(goalStatus, dataQuality, goalDeviationPercent),
    effectiveTargets: input.effectiveTargets,
    goalStatus,
    decisionBucket,
    priorityScore: resolvePriorityScore({
      decisionBucket,
      goalStatus,
      goalDeviationPercent,
      adSpend: input.adSpend,
      spendWithoutRevenue,
    }),
    goalDeviationPercent,
    saleDays: input.saleDays,
    spendWithoutRevenue,
    dataQuality,
    recommendation: resolveRecommendation({
      decisionBucket,
      goalStatus,
      dataQuality,
      spendWithoutRevenue,
      entityKind: input.entityKind,
      profitabilityBlocked,
      profitabilityUnavailable,
      netProfit: entityNetProfit,
      netMargin: entityNetMargin,
    }),
    isReadyToScale,
    isSubinvested,
    potentialSavings,
  };
}

export function resolveAdsEffectiveTargets(input: {
  accountGoal: Pick<AdsAccountGoalRow, "acosTarget" | "roasTarget"> | null;
  campaignGoal: Pick<AdsCampaignGoalRow, "acosTarget" | "roasTarget"> | null;
  marketplaceAcosTarget: number | null;
  marketplaceRoasTarget: number | null;
}): AdsEffectiveTargets {
  const acos = resolveTarget(
    input.campaignGoal?.acosTarget ?? null,
    input.accountGoal?.acosTarget ?? null,
    input.marketplaceAcosTarget,
  );
  const roas = resolveTarget(
    input.campaignGoal?.roasTarget ?? null,
    input.accountGoal?.roasTarget ?? null,
    input.marketplaceRoasTarget,
  );
  return {
    acosTarget: acos.value,
    roasTarget: roas.value,
    acosSource: acos.source,
    roasSource: roas.source,
  };
}

export function compareAdsPriorityRows<T extends {
  status: string;
  priorityScore: number;
  adSpend: number;
}>(left: T, right: T): number {
  const leftPaused = isPausedStatus(left.status);
  const rightPaused = isPausedStatus(right.status);
  if (leftPaused !== rightPaused) return leftPaused ? 1 : -1;
  if (right.priorityScore !== left.priorityScore) {
    return right.priorityScore - left.priorityScore;
  }
  return right.adSpend - left.adSpend;
}

export function summarizeAdsDecisionRows<T extends {
  adSpend: number;
  totalAmount: number;
  roas: number;
}>(rows: T[]): AdsCampaignDecisionSummary {
  return {
    count: rows.length,
    adSpend: rows.reduce((sum, row) => sum + row.adSpend, 0),
    totalAmount: rows.reduce((sum, row) => sum + row.totalAmount, 0),
    estimatedGrowth: rows.reduce(
      (sum, row) => sum + row.adSpend * 0.2 * row.roas,
      0,
    ),
  };
}

export function computeAdsOrbScore<T extends {
  adSpend: number;
  goalStatus: AdsGoalStatus;
  spendWithoutRevenue: number;
}>(
  activeRows: T[],
  readyCount: number,
  subinvestedCount: number,
): AdsOrbScoreSummary {
  if (activeRows.length === 0) return { score: 0, level: "Crítico" };

  const totalSpend = activeRows.reduce((sum, row) => sum + row.adSpend, 0);
  const outsideRatio =
    activeRows.filter((row) => row.goalStatus === "outside").length /
    activeRows.length;
  const nearRatio =
    activeRows.filter((row) => row.goalStatus === "near_limit").length /
    activeRows.length;
  const noGoalRatio =
    activeRows.filter((row) => row.goalStatus === "no_goal").length /
    activeRows.length;
  const spendWithoutRevenueRatio =
    totalSpend > 0
      ? activeRows.reduce((sum, row) => sum + row.spendWithoutRevenue, 0) /
        totalSpend
      : 0;
  const opportunityBonus = Math.min(
    10,
    ((readyCount + subinvestedCount) / activeRows.length) * 10,
  );
  const rawScore =
    100 -
    outsideRatio * 40 -
    nearRatio * 15 -
    noGoalRatio * 10 -
    spendWithoutRevenueRatio * 20 +
    opportunityBonus;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  return { score, level: resolveOrbLevel(score) };
}

export function buildAdsDiagnostics(input: {
  entityLabel: string;
  insideCount: number;
  readyCount: number;
  outsideCount: number;
  savingsAmount: number;
  subinvestedCount: number;
  noGoalCount: number;
}): AdsDiagnosticInsight[] {
  const diagnostics: AdsDiagnosticInsight[] = [];
  if (input.insideCount > 0) {
    diagnostics.push({
      type: "success",
      message: `${input.insideCount} ${pluralize(input.entityLabel, input.insideCount)} dentro da meta.`,
      count: input.insideCount,
    });
  }
  if (input.readyCount > 0) {
    const readyLabel =
      input.entityLabel === "campanha"
        ? input.readyCount > 1 ? "prontas" : "pronta"
        : input.readyCount > 1 ? "prontos" : "pronto";
    diagnostics.push({
      type: "growth",
      message: `${input.readyCount} ${pluralize(input.entityLabel, input.readyCount)} ${readyLabel} para escalar.`,
      count: input.readyCount,
    });
  }
  if (input.outsideCount > 0) {
    diagnostics.push({
      type: "warning",
      message: `${input.outsideCount} ${pluralize(input.entityLabel, input.outsideCount)} fora dos limites definidos.`,
      count: input.outsideCount,
    });
  }
  if (input.savingsAmount > 0) {
    diagnostics.push({
      type: "savings",
      message: `Potencial de recuperação de orçamento identificado em ${pluralize(input.entityLabel, 2)} ineficientes.`,
    });
  }
  if (input.subinvestedCount > 0) {
    const subinvestedLabel =
      input.entityLabel === "campanha" ? "subinvestidas" : "subinvestidos";
    diagnostics.push({
      type: "growth",
      message: `Oportunidade de crescimento detectada em ${pluralize(input.entityLabel, 2)} eficientes e ${subinvestedLabel}.`,
      count: input.subinvestedCount,
    });
  }
  if (input.noGoalCount > 0) {
    diagnostics.push({
      type: "info",
      message: `${input.noGoalCount} ${pluralize(input.entityLabel, input.noGoalCount)} sem meta efetiva para diagnóstico completo.`,
      count: input.noGoalCount,
    });
  }
  if (diagnostics.length === 0) {
    diagnostics.push({
      type: "info",
      message: "Ainda não há volume suficiente para gerar um diagnóstico estratégico no período.",
    });
  }
  return diagnostics;
}

export function commonAdsTarget<T extends {
  effectiveTargets: AdsEffectiveTargets;
}>(rows: T[], metric: "acosTarget" | "roasTarget"): number | null {
  const values = rows
    .map((row) => row.effectiveTargets[metric])
    .filter((value): value is number => value !== null);
  if (values.length === 0) return null;
  const first = values[0];
  return values.every((value) => Math.abs(value - first) < 0.0001)
    ? first
    : null;
}

export function resolveRequiredSaleDays(dateFrom: Date, dateTo: Date): number {
  const days = Math.max(
    1,
    Math.round((dateTo.getTime() - dateFrom.getTime()) / 86_400_000) + 1,
  );
  if (days <= 1) return 1;
  if (days <= 7) return 2;
  return 3;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function normalizeStatus(status: string | null | undefined): string {
  const normalized = status?.trim().toLowerCase() || "paused";
  if (normalized === "ongoing" || normalized === "learning") return "active";
  if (normalized === "scheduled") return "paused";
  if (
    normalized === "ended" ||
    normalized === "deleted" ||
    normalized === "closed" ||
    normalized === "unavailable"
  ) {
    return "archived";
  }
  return normalized;
}

export function isPausedStatus(status: string): boolean {
  const normalized = normalizeStatus(status);
  return normalized === "paused" || normalized === "archived";
}

export function campaignGoalKey(
  marketplaceAccountId: string,
  campaignId: string,
): string {
  return `${marketplaceAccountId}:${campaignId}`;
}

function resolveTarget(
  campaignTarget: number | null,
  accountTarget: number | null,
  marketplaceTarget: number | null,
): { value: number | null; source: AdsGoalSource } {
  if (campaignTarget !== null) return { value: campaignTarget, source: "campaign" };
  if (accountTarget !== null) return { value: accountTarget, source: "account" };
  if (marketplaceTarget !== null) return { value: marketplaceTarget, source: "marketplace" };
  return { value: null, source: "none" };
}

function resolveGoalStatus(input: {
  acos: number;
  roas: number;
  hasGoal: boolean;
  spendWithoutRevenue: number;
  targets: AdsEffectiveTargets;
}): AdsGoalStatus {
  if (input.spendWithoutRevenue > 0) return "outside";
  if (!input.hasGoal) return "no_goal";

  const acosOutside =
    input.targets.acosTarget !== null && input.acos > input.targets.acosTarget;
  const roasOutside =
    input.targets.roasTarget !== null && input.roas < input.targets.roasTarget;
  if (acosOutside || roasOutside) return "outside";

  const nearAcos =
    input.targets.acosTarget !== null &&
    input.acos >= input.targets.acosTarget * 0.9;
  const nearRoas =
    input.targets.roasTarget !== null &&
    input.roas <= input.targets.roasTarget * 1.1;
  return nearAcos || nearRoas ? "near_limit" : "inside";
}

function resolveGoalDeviation(input: {
  acos: number;
  roas: number;
  spendWithoutRevenue: number;
  targets: AdsEffectiveTargets;
}): number {
  if (input.spendWithoutRevenue > 0) return 100;
  const deviations: number[] = [];
  if (input.targets.acosTarget !== null && input.targets.acosTarget > 0) {
    deviations.push(
      ((input.acos - input.targets.acosTarget) / input.targets.acosTarget) *
        100,
    );
  }
  if (input.targets.roasTarget !== null && input.targets.roasTarget > 0) {
    deviations.push(
      ((input.targets.roasTarget - input.roas) / input.targets.roasTarget) *
        100,
    );
  }
  return Math.max(0, ...deviations);
}

function resolvePotentialSavings(input: {
  adSpend: number;
  totalAmount: number;
  spendWithoutRevenue: number;
  goalStatus: AdsGoalStatus;
  targets: AdsEffectiveTargets;
}): number {
  if (input.goalStatus !== "outside") return 0;
  if (input.spendWithoutRevenue > 0) return input.adSpend;
  if (input.totalAmount <= 0) return input.adSpend;

  const allowedByAcos =
    input.targets.acosTarget !== null
      ? input.totalAmount * (input.targets.acosTarget / 100)
      : Number.POSITIVE_INFINITY;
  const allowedByRoas =
    input.targets.roasTarget !== null && input.targets.roasTarget > 0
      ? input.totalAmount / input.targets.roasTarget
      : Number.POSITIVE_INFINITY;
  const allowedSpend = Math.min(allowedByAcos, allowedByRoas);
  if (!Number.isFinite(allowedSpend)) return 0;
  return Math.max(0, input.adSpend - allowedSpend);
}

function resolveDataQuality(input: {
  hasGoal: boolean;
  spendWithoutRevenue: number;
  enoughData: boolean;
}): AdsDataQuality {
  if (input.spendWithoutRevenue > 0) return "no_sales";
  if (!input.hasGoal) return "no_goal";
  return input.enoughData ? "enough_data" : "low_volume";
}

function resolveDecisionBucket(input: {
  paused: boolean;
  goalStatus: AdsGoalStatus;
  isReadyToScale: boolean;
  isSubinvested: boolean;
}): AdsDecisionBucket {
  if (input.paused) return "paused";
  if (input.goalStatus === "outside") return "outside_goal";
  if (input.goalStatus === "no_goal") return "no_goal";
  if (input.isSubinvested) return "subinvested";
  if (input.isReadyToScale) return "ready_to_scale";
  return "monitor";
}

function resolveHealth(
  goalStatus: AdsGoalStatus,
  dataQuality: AdsDataQuality,
  deviation: number,
): CampaignHealth {
  if (goalStatus === "outside") {
    return deviation >= 20 || dataQuality === "no_sales" ? "critical" : "warning";
  }
  if (goalStatus === "near_limit") return "warning";
  if (goalStatus === "inside") {
    return dataQuality === "enough_data" ? "excellent" : "good";
  }
  return null;
}

function resolvePriorityScore(input: {
  decisionBucket: AdsDecisionBucket;
  goalStatus: AdsGoalStatus;
  goalDeviationPercent: number;
  adSpend: number;
  spendWithoutRevenue: number;
}): number {
  const spendWeight = Math.min(120, Math.log10(input.adSpend + 1) * 32);
  if (input.decisionBucket === "paused") return 0;
  if (input.decisionBucket === "outside_goal") {
    return (
      900 +
      Math.min(220, input.goalDeviationPercent * 2) +
      spendWeight +
      input.spendWithoutRevenue
    );
  }
  if (input.decisionBucket === "subinvested") return 780 + spendWeight;
  if (input.decisionBucket === "ready_to_scale") return 720 + spendWeight;
  if (input.goalStatus === "near_limit") return 620 + spendWeight;
  if (input.decisionBucket === "no_goal") return 300 + spendWeight;
  return 500 + spendWeight;
}

function resolveRecommendation(input: {
  decisionBucket: AdsDecisionBucket;
  goalStatus: AdsGoalStatus;
  dataQuality: AdsDataQuality;
  spendWithoutRevenue: number;
  entityKind: AdsDecisionEntityKind;
  profitabilityBlocked: boolean;
  profitabilityUnavailable: boolean;
  netProfit: number | null;
  netMargin: number | null;
}): string {
  const label = input.entityKind === "campaign" ? "Campanha" : "Anúncio";
  const lower = input.entityKind === "campaign" ? "campanha" : "anúncio";
  const paused = input.entityKind === "campaign" ? "pausada" : "pausado";
  const kept = input.entityKind === "campaign" ? "Mantida" : "Mantido";
  const reviewed = input.entityKind === "campaign" ? "revisada" : "revisado";
  const close = input.entityKind === "campaign" ? "próxima" : "próximo";

  if (input.decisionBucket === "paused") {
    return `${label} ${paused}. ${kept} fora da área principal para reduzir ruído operacional.`;
  }
  if (input.spendWithoutRevenue > 0) {
    return `${label} consumiu investimento sem receita atribuída no período. Revise antes de ampliar orçamento.`;
  }
  if (input.profitabilityBlocked && input.entityKind === "campaign") {
    return input.netProfit !== null && input.netProfit < 0
      ? "Campanha gerou vendas, mas terminou no prejuízo. Ajuste custo, frete ou investimento antes de escalar."
      : "Campanha terminou sem lucro ou margem positiva. Ajuste custo, frete ou investimento antes de escalar.";
  }
  if (input.decisionBucket === "outside_goal") {
    return `${label} está fora dos limites definidos e deve ser ${reviewed} para recuperar eficiência.`;
  }
  if (input.profitabilityUnavailable) {
    return "Lucro e margem da campanha ainda não estão disponíveis para confirmar uma oportunidade de escala.";
  }
  if (input.decisionBucket === "subinvested") {
    return `${label} tem alta eficiência com baixo investimento. Avalie aumento gradual de orçamento.`;
  }
  if (input.decisionBucket === "ready_to_scale") {
    return `${label} opera com lucro, margem acima de 1% e folga em relação às metas. Existe espaço para escalar com cautela.`;
  }
  if (
    input.entityKind === "campaign" &&
    input.goalStatus === "inside" &&
    input.netMargin !== null &&
    input.netMargin <= MIN_SCALE_NET_MARGIN_PERCENT
  ) {
    return "Campanha está dentro das metas, mas a margem após Ads precisa ficar acima de 1% para escalar.";
  }
  if (input.goalStatus === "near_limit") {
    return `${label} está ${close} do limite da meta. Acompanhe antes de aumentar investimento.`;
  }
  if (input.dataQuality === "low_volume") {
    return `${label} está dentro da meta, mas ainda tem baixo volume para uma decisão agressiva.`;
  }
  if (input.goalStatus === "no_goal") {
    return `Defina uma meta de ACOS ou ROAS para habilitar diagnóstico estratégico neste ${lower}.`;
  }
  return `${label} dentro da estratégia definida para o período.`;
}

function isHighlyEfficient(input: {
  acos: number;
  roas: number;
  targets: AdsEffectiveTargets;
}): boolean {
  const roasEfficient =
    input.targets.roasTarget !== null &&
    input.roas >= input.targets.roasTarget * 1.5;
  const acosEfficient =
    input.targets.acosTarget !== null &&
    input.acos <= input.targets.acosTarget * 0.65;
  return roasEfficient || acosEfficient;
}

function resolveOrbLevel(score: number): AdsOrbScoreSummary["level"] {
  if (score >= 90) return "Elite";
  if (score >= 75) return "Forte";
  if (score >= 60) return "Atenção";
  return "Crítico";
}

function pluralize(label: string, count: number): string {
  if (count === 1) return label;
  if (label.endsWith("ão")) return `${label.slice(0, -2)}ões`;
  return `${label}s`;
}

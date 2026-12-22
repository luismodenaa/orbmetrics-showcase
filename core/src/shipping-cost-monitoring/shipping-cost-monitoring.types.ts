import type {
  Marketplace,
  ShippingCostCauseHint,
  ShippingCostChangeDirection,
  ShippingCostObservationEligibility,
  ShippingCostObservationSource,
  ShippingCostPayerClass,
  ShippingCostReviewStatus,
  ShippingCostSystemStatus,
  ShippingPackageSource,
} from "@prisma/client";
import type {
  KnownShipmentEvidenceContext,
  NormalizedPackageDimensions,
  NormalizedShipmentEvidence,
  OrderItem,
} from "../integrations/base/marketplace.types";

export const SHIPPING_COST_MONITOR_RULE = {
  version: 1,
  baselineWindowSize: 10,
  minimumBaselineSamples: 3,
  minimumModeRatio: 0.6,
  toleranceCents: 5,
  confirmationCount: 2,
  stableProbeTtlMs: 24 * 60 * 60 * 1_000,
  auditProbeTtlMs: 72 * 60 * 60 * 1_000,
  coldRetryTtlMs: 7 * 24 * 60 * 60 * 1_000,
  maxAuditProbesPerPass: 40,
  maxSeedProbesPerPass: 40,
  maxRecentProbesPerPass: 100,
} as const;

export const SHIPPING_COST_NO_VARIATION_KEY = "__NO_VARIATION__";

export interface RecordShipmentEvidenceInput {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  source: ShippingCostObservationSource;
  evidence: NormalizedShipmentEvidence;
}

export interface RecordListingPackageInput {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  externalItemId: string;
  variationKey?: string | null;
  dimensions: NormalizedPackageDimensions;
  observedAt: Date;
  captureReason: string;
}

export interface ShippingPackageSnapshotWrite extends RecordListingPackageInput {
  variationKey: string;
  source: ShippingPackageSource;
  contentHash: string;
  shipmentExternalId: string | null;
}

export interface ShippingCostOrderContext {
  externalId: string;
  status: string;
  dateCreated: Date;
  dateClosed: Date | null;
}

export type ShippingCostProbeSource =
  | "webhook"
  | "orders_reconcile"
  | "audit"
  | "seed";

export type ShippingCostProbeReason =
  | "suspected_confirmation"
  | "cold_sample"
  | "cold_retry"
  | "package_changed"
  | "ttl_expired";

export interface ShippingCostReconcileCandidate {
  shipmentExternalId: string;
  orderExternalId: string;
  status: string;
  orderItems: OrderItem[];
  dateCreated: Date;
  dateClosed: Date | null;
  dateLastUpdated: Date;
  providerRevision?: string;
}

export interface PlannedShippingCostProbe {
  shipmentExternalId: string;
  providerRevision?: string;
  profileHint: string;
  sampleOrdinal: number;
  reason: ShippingCostProbeReason;
}

export interface ShippingCostReconcilePlanStats {
  candidates: number;
  profiles: number;
  selected: number;
  deferredByPassLimit: number;
  skipped: {
    invalidContext: number;
    ineligibleOrder: number;
    alreadyObserved: number;
    stableWithinTtl: number;
    coldSampleLimit: number;
    seedBaselineReady: number;
  };
}

export interface ShippingCostReconcilePlan {
  probes: PlannedShippingCostProbe[];
  stats: ShippingCostReconcilePlanStats;
}

export interface PrepareShippingCostProbeInput {
  marketplaceAccountId: string;
  shipmentExternalId: string;
  source: ShippingCostProbeSource;
  plannedAt?: Date;
  force?: boolean;
  allowLocalItems?: boolean;
}

export interface PreparedShippingCostProbe {
  shouldProbe: boolean;
  skipReason: string | null;
  knownContext: KnownShipmentEvidenceContext | null;
  profileHint: string | null;
}

export interface ShippingCostLocalOrderRow {
  externalId: string;
  status: string;
  orderItems: unknown;
  dateCreated: Date;
  dateClosed: Date | null;
  dateLastUpdated: Date;
}

export interface ShippingCostPlanningState {
  externalItemId: string;
  variationKey: string;
  quantity: number;
  baselineCents: number | null;
  candidateCount: number;
  activeChangeFingerprint: string | null;
  updatedAt: Date;
}

export interface ShippingCostPlanningObservationSummary {
  externalItemId: string;
  variationKey: string;
  quantity: number;
  sampleCount: number;
  lastObservedAt: Date | null;
}

export interface ShippingCostPlanningPackage {
  externalItemId: string;
  variationKey: string;
  validFrom: Date;
}

export interface ShippingCostPlanningContext {
  states: ShippingCostPlanningState[];
  observationSummaries: ShippingCostPlanningObservationSummary[];
  observedShipmentIds: Set<string>;
  packages: ShippingCostPlanningPackage[];
}

export interface ShippingCostObservationWrite {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  monitorKey: string;
  shipmentExternalId: string;
  orderExternalId: string;
  externalItemId: string;
  variationKey: string;
  quantity: number;
  shipmentStatus: string | null;
  shipmentSubstatus: string | null;
  logisticMode: string | null;
  logisticType: string | null;
  logisticDirection: string | null;
  payerClass: ShippingCostPayerClass;
  sellerCostCents: number | null;
  receiverCostCents: number | null;
  grossCostCents: number | null;
  sellerDiscountSignature: string | null;
  contentHash: string;
  eligibility: ShippingCostObservationEligibility;
  ineligibilityReason: string | null;
  source: ShippingCostObservationSource;
  providerCreatedAt: Date | null;
  providerLastUpdatedAt: Date | null;
  saleAt: Date;
  packageSnapshotId: string | null;
}

export interface ShippingCostObservationSnapshot {
  id: string;
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  monitorKey: string;
  shipmentExternalId: string;
  orderExternalId: string;
  externalItemId: string;
  variationKey: string;
  quantity: number;
  logisticMode: string | null;
  logisticType: string | null;
  payerClass: ShippingCostPayerClass;
  sellerCostCents: number | null;
  sellerDiscountSignature: string | null;
  source: ShippingCostObservationSource;
  saleAt: Date;
  packageSnapshotId: string | null;
  processedAt: Date | null;
}

export interface ShippingCostMonitorStateSnapshot {
  id: string;
  baselineCents: number | null;
  baselineSampleSize: number;
  candidateCents: number | null;
  candidateCount: number;
  candidateStartedAt: Date | null;
  activeChangeFingerprint: string | null;
  lastObservationId: string | null;
  lastObservationAt: Date | null;
  ruleVersion: number;
}

export interface ShippingPackageSnapshotView {
  id: string;
  source: ShippingPackageSource;
  heightMm: number | null;
  widthMm: number | null;
  lengthMm: number | null;
  weightGrams: number | null;
  validFrom: Date;
  lastObservedAt: Date;
}

export interface ShippingCostDetectorContext {
  observation: ShippingCostObservationSnapshot;
  state: ShippingCostMonitorStateSnapshot | null;
  recentEligibleCosts: Array<{
    observationId: string;
    shipmentExternalId: string;
    sellerCostCents: number;
    sellerDiscountSignature: string | null;
    saleAt: Date;
  }>;
  item: {
    title: string;
    sku: string | null;
    thumbnail: string | null;
    permalink: string | null;
  };
  estimatedMonthlyUnits: number | null;
  estimateWindowFrom: Date | null;
  estimateWindowTo: Date | null;
  previousPackage: ShippingPackageSnapshotView | null;
  currentPackage: ShippingPackageSnapshotView | null;
}

export interface ShippingCostMonitorStateUpdate {
  baselineCents: number | null;
  baselineSampleSize: number;
  candidateCents: number | null;
  candidateCount: number;
  candidateStartedAt: Date | null;
  activeChangeFingerprint: string | null;
  lastObservationId: string;
  lastObservationAt: Date;
  ruleVersion: number;
}

export interface ShippingCostEventCreate {
  fingerprint: string;
  direction: ShippingCostChangeDirection;
  previousCostCents: number;
  currentCostCents: number;
  differenceCents: number;
  causeHint: ShippingCostCauseHint;
}

export interface ShippingCostDetectorDecision {
  state: ShippingCostMonitorStateUpdate | null;
  dismissFingerprint?: string | null;
  createEvent?: ShippingCostEventCreate;
  confirmFingerprint?: string;
  evidenceRole?: "TRIGGER" | "CONFIRMATION";
  outcome:
    | "baseline_learning"
    | "baseline_established"
    | "stable"
    | "suspected"
    | "confirmed"
    | "dismissed"
    | "stale";
}

export interface ShippingCostProcessingResult {
  outcome: ShippingCostDetectorDecision["outcome"] | "duplicate";
  eventChanged: boolean;
  eventId: string | null;
}

export interface ShippingCostMonitoringListFilters {
  accountIds: string[];
  dateFrom: Date;
  dateTo: Date;
  systemStatus?: ShippingCostSystemStatus;
  direction?: ShippingCostChangeDirection;
  reviewStatus?: ShippingCostReviewStatus;
  search?: string;
  page: number;
  pageSize: number;
}

export interface ShippingCostMonitoringSummary {
  monitoredCount: number;
  confirmedIncreases: number;
  confirmedDecreases: number;
  suspectedCount: number;
  estimatedMonthlyImpactCents: number;
}

export interface ShippingCostMonitoringHistoryGroup {
  detectedAt: Date;
  systemStatus: ShippingCostSystemStatus;
  direction: ShippingCostChangeDirection;
  count: number;
}

export interface ShippingCostMonitoringHistoryPoint {
  date: string;
  confirmedIncreases: number;
  confirmedDecreases: number;
  suspectedCount: number;
}

export interface ShippingCostMonitoringAlert {
  count: number;
  estimatedMonthlyImpactCents: number;
}

export class ShippingCostOrderPendingError extends Error {
  constructor(readonly orderExternalId: string) {
    super(
      `Pedido ${orderExternalId} ainda não está persistido para processar o shipment`,
    );
    this.name = "ShippingCostOrderPendingError";
  }
}

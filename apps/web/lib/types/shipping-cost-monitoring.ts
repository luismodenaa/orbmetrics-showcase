export type ShippingCostSystemStatus =
  | "SUSPECTED"
  | "CONFIRMED"
  | "DISMISSED";

export type ShippingCostReviewStatus =
  | "PENDING"
  | "VERIFIED"
  | "IGNORED";

export type ShippingCostDirection = "INCREASE" | "DECREASE";

export type ShippingCostCauseHint =
  | "PACKAGE_DIMENSIONS"
  | "WEIGHT"
  | "LOGISTIC_MODE"
  | "DISCOUNT"
  | "UNKNOWN";

export interface ShippingPackageMeasurement {
  heightMm?: number | null;
  widthMm?: number | null;
  lengthMm?: number | null;
  heightCm?: number | null;
  widthCm?: number | null;
  lengthCm?: number | null;
  weightGrams?: number | null;
  source?: string | null;
  observedAt?: string | null;
  lastObservedAt?: string | null;
}

export interface ShippingCostMonitoringSummary {
  monitoredCount: number;
  confirmedIncreases: number;
  confirmedDecreases: number;
  suspectedCount: number;
  estimatedMonthlyImpactCents: number;
  history: ShippingCostMonitoringHistoryPoint[];
}

export interface ShippingCostMonitoringHistoryPoint {
  date: string;
  confirmedIncreases: number;
  confirmedDecreases: number;
  suspectedCount: number;
}

export interface ShippingCostChangeEvent {
  id: string;
  marketplace: string;
  marketplaceAccountId: string;
  externalItemId: string;
  itemTitle: string;
  itemSku?: string | null;
  itemThumbnail?: string | null;
  itemPermalink?: string | null;
  variationKey?: string | null;
  logisticMode?: string | null;
  logisticType?: string | null;
  systemStatus: ShippingCostSystemStatus;
  reviewStatus: ShippingCostReviewStatus;
  detectedAt: string;
  confirmedAt?: string | null;
  previousCostCents: number;
  currentCostCents: number;
  differenceCents: number;
  differencePercent?: number | null;
  estimatedMonthlyImpactCents?: number | null;
  causeHint: ShippingCostCauseHint;
  previousPackage?: ShippingPackageMeasurement | null;
  currentPackage?: ShippingPackageMeasurement | null;
  evidenceCount: number;
}

export interface ShippingCostEvidence {
  id: string;
  role?: "BASELINE" | "TRIGGER" | "CONFIRMATION" | string;
  shipmentExternalId?: string | null;
  orderExternalId?: string | null;
  saleAt?: string | null;
  sellerCostCents?: number | null;
  quantity?: number | null;
  logisticMode?: string | null;
  logisticType?: string | null;
  eligible?: boolean;
  exclusionReason?: string | null;
  package?: ShippingPackageMeasurement | null;
}

export interface ShippingCostChangeEventDetail
  extends ShippingCostChangeEvent {
  baselineCostCents?: number | null;
  baselineSampleSize?: number | null;
  ruleVersion?: number | string | null;
  evidences?: ShippingCostEvidence[];
}

export interface ShippingCostMonitoringResponse {
  items: ShippingCostChangeEvent[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ShippingCostMonitoringFilters {
  companyId?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
  dateFrom: string;
  dateTo: string;
  systemStatus?: ShippingCostSystemStatus;
  direction?: ShippingCostDirection;
  reviewStatus?: ShippingCostReviewStatus;
  search?: string;
  page: number;
  pageSize: number;
}

import type { Prisma, ShippingCostReviewStatus } from "@prisma/client";
import type {
  ShippingCostDetectorContext,
  ShippingCostDetectorDecision,
  ShippingCostMonitoringAlert,
  ShippingCostMonitoringHistoryGroup,
  ShippingCostMonitoringListFilters,
  ShippingCostMonitoringSummary,
  ShippingCostObservationWrite,
  ShippingCostOrderContext,
  ShippingCostLocalOrderRow,
  ShippingCostPlanningContext,
  ShippingCostProcessingResult,
  ShippingPackageSnapshotWrite,
} from "../shipping-cost-monitoring.types";

const SHIPPING_COST_EVENT_LIST_INCLUDE = {
  previousPackageSnapshot: true,
  currentPackageSnapshot: true,
  _count: { select: { evidence: true } },
} as const satisfies Prisma.ShippingCostChangeEventInclude;

const SHIPPING_COST_EVENT_DETAIL_INCLUDE = {
  previousPackageSnapshot: true,
  currentPackageSnapshot: true,
  monitorState: true,
  evidence: {
    include: {
      observation: {
        include: { packageSnapshot: true },
      },
    },
    orderBy: { createdAt: "asc" },
  },
} as const satisfies Prisma.ShippingCostChangeEventInclude;

export type ShippingCostEventListRecord =
  Prisma.ShippingCostChangeEventGetPayload<{
    include: typeof SHIPPING_COST_EVENT_LIST_INCLUDE;
  }>;

export type ShippingCostEventDetailRecord =
  Prisma.ShippingCostChangeEventGetPayload<{
    include: typeof SHIPPING_COST_EVENT_DETAIL_INCLUDE;
  }>;

export interface ShippingCostEventsPage {
  items: ShippingCostEventListRecord[];
  page: number;
  pageSize: number;
  total: number;
}

export interface IShippingCostMonitoringRepository {
  findOrderContexts(
    marketplaceAccountId: string,
    orderExternalIds: string[],
  ): Promise<Map<string, ShippingCostOrderContext>>;
  findLocalOrdersByShipmentId(
    marketplaceAccountId: string,
    shipmentExternalId: string,
  ): Promise<ShippingCostLocalOrderRow[]>;
  findPlanningContext(
    marketplaceAccountId: string,
    externalItemIds: string[],
    shipmentExternalIds: string[],
  ): Promise<ShippingCostPlanningContext>;
  upsertPackageSnapshot(
    input: ShippingPackageSnapshotWrite,
  ): Promise<{ id: string }>;
  upsertObservation(
    input: ShippingCostObservationWrite,
  ): Promise<{ id: string; shouldProcess: boolean }>;
  processObservationAtomically(
    observationId: string,
    evaluator: (
      context: ShippingCostDetectorContext,
    ) => ShippingCostDetectorDecision,
  ): Promise<ShippingCostProcessingResult>;
  listEvents(
    userId: string,
    filters: ShippingCostMonitoringListFilters,
  ): Promise<ShippingCostEventsPage>;
  getMonitoringSummary(
    userId: string,
    filters: Pick<
      ShippingCostMonitoringListFilters,
      "accountIds" | "dateFrom" | "dateTo"
    >,
  ): Promise<ShippingCostMonitoringSummary>;
  getMonitoringHistory(
    userId: string,
    filters: Pick<
      ShippingCostMonitoringListFilters,
      "accountIds" | "dateFrom" | "dateTo"
    >,
  ): Promise<ShippingCostMonitoringHistoryGroup[]>;
  findEventDetail(
    userId: string,
    eventId: string,
  ): Promise<ShippingCostEventDetailRecord | null>;
  updateReviewStatus(
    userId: string,
    eventId: string,
    reviewerUserId: string,
    reviewStatus: ShippingCostReviewStatus,
  ): Promise<ShippingCostEventListRecord | null>;
  getAlertSummary(
    userId: string,
    filters: Pick<
      ShippingCostMonitoringListFilters,
      "accountIds" | "dateFrom" | "dateTo"
    >,
  ): Promise<ShippingCostMonitoringAlert>;
}

export { SHIPPING_COST_EVENT_DETAIL_INCLUDE, SHIPPING_COST_EVENT_LIST_INCLUDE };

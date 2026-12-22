import type { NormalizedItem } from "../../integrations/base/marketplace.types";
import type {
  RecordListingPackageInput,
  RecordShipmentEvidenceInput,
  PrepareShippingCostProbeInput,
  PreparedShippingCostProbe,
  ShippingCostProbeSource,
  ShippingCostReconcileCandidate,
  ShippingCostReconcilePlan,
  ShippingCostProcessingResult,
} from "../shipping-cost-monitoring.types";
import type { ShippingCostReviewStatus } from "@prisma/client";
import type { ShippingCostEventListRecord } from "./i-shipping-cost-monitoring.repository";

export interface IShippingCostMonitoringService {
  planShipmentReconciles(input: {
    marketplaceAccountId: string;
    source: ShippingCostProbeSource;
    candidates: ShippingCostReconcileCandidate[];
    now?: Date;
  }): Promise<ShippingCostReconcilePlan>;
  prepareShipmentProbe(
    input: PrepareShippingCostProbeInput,
  ): Promise<PreparedShippingCostProbe>;
  recordShipmentEvidence(
    input: RecordShipmentEvidenceInput,
  ): Promise<ShippingCostProcessingResult[]>;
  recordListingPackage(input: RecordListingPackageInput): Promise<void>;
  recordListingPackages(
    account: {
      id: string;
      userId: string;
      marketplace: RecordListingPackageInput["marketplace"];
    },
    items: NormalizedItem[],
    observedAt: Date,
    captureReason: string,
  ): Promise<void>;
  updateReviewStatus(
    ownerUserId: string,
    eventId: string,
    reviewerUserId: string,
    reviewStatus: ShippingCostReviewStatus,
  ): Promise<ShippingCostEventListRecord | null>;
}

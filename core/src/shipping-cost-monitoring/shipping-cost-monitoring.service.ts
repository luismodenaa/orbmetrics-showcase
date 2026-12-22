import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  ShippingCostObservationEligibility,
  ShippingCostPayerClass,
  ShippingCostReviewStatus,
  ShippingPackageSource,
} from "@prisma/client";
import type {
  KnownShipmentEvidenceContext,
  NormalizedItem,
  NormalizedPackageDimensions,
  NormalizedShipmentDiscount,
  NormalizedShipmentItem,
  OrderItem,
} from "../integrations/base/marketplace.types";
import { ORDER_REVENUE_STATUSES } from "../orders/order-status-groups";
import { CacheService } from "../cache/cache.service";
import type { IShippingCostMonitoringService } from "./interfaces/i-shipping-cost-monitoring.service";
import type { ShippingCostEventListRecord } from "./interfaces/i-shipping-cost-monitoring.repository";
import { ShippingCostMonitoringRepository } from "./shipping-cost-monitoring.repository";
import { ShippingCostDetector } from "./shipping-cost-detector";
import {
  SHIPPING_COST_MONITOR_RULE,
  SHIPPING_COST_NO_VARIATION_KEY,
  ShippingCostOrderPendingError,
  type RecordListingPackageInput,
  type RecordShipmentEvidenceInput,
  type PlannedShippingCostProbe,
  type PrepareShippingCostProbeInput,
  type PreparedShippingCostProbe,
  type ShippingCostPlanningContext,
  type ShippingCostProbeReason,
  type ShippingCostProbeSource,
  type ShippingCostReconcileCandidate,
  type ShippingCostReconcilePlan,
  type ShippingCostObservationWrite,
  type ShippingCostOrderContext,
  type ShippingCostProcessingResult,
} from "./shipping-cost-monitoring.types";

const REVENUE_STATUSES = new Set<string>(ORDER_REVENUE_STATUSES);
const CANCELLED_SHIPMENT_STATUSES = new Set([
  "cancelled",
  "canceled",
  "not_delivered",
]);
const PROFILE_SEPARATOR = "\u001f";

interface NormalizedPlanningCandidate {
  shipmentExternalId: string;
  providerRevision?: string;
  dateLastUpdated: Date;
  item: OrderItem;
  variationKey: string;
  profileHint: string;
  lookupKey: string;
}

interface ProfileProbeSelection {
  probes: PlannedShippingCostProbe[];
  reason: ShippingCostProbeReason;
  lastCheckedAt: Date | null;
}

@Injectable()
export class ShippingCostMonitoringService implements IShippingCostMonitoringService {
  constructor(
    private readonly repository: ShippingCostMonitoringRepository,
    private readonly detector: ShippingCostDetector,
    private readonly cacheService: CacheService,
  ) {}

  isShipmentPendingOrderAvailable(
    marketplaceAccountId: string,
    orderExternalId: string,
  ): Promise<boolean> {
    return this.repository.isShipmentPendingOrderAvailable(
      marketplaceAccountId,
      orderExternalId,
    );
  }

  async planShipmentReconciles(input: {
    marketplaceAccountId: string;
    source: ShippingCostProbeSource;
    candidates: ShippingCostReconcileCandidate[];
    now?: Date;
  }): Promise<ShippingCostReconcilePlan> {
    const now = input.now ?? new Date();
    const stats: ShippingCostReconcilePlan["stats"] = {
      candidates: input.candidates.length,
      profiles: 0,
      selected: 0,
      deferredByPassLimit: 0,
      skipped: {
        invalidContext: 0,
        ineligibleOrder: 0,
        alreadyObserved: 0,
        stableWithinTtl: 0,
        coldSampleLimit: 0,
        seedBaselineReady: 0,
      },
    };

    const shipmentOccurrences = new Map<string, number>();
    for (const candidate of input.candidates) {
      shipmentOccurrences.set(
        candidate.shipmentExternalId,
        (shipmentOccurrences.get(candidate.shipmentExternalId) ?? 0) + 1,
      );
    }

    const normalized: NormalizedPlanningCandidate[] = [];
    for (const candidate of input.candidates) {
      if (
        !candidate.shipmentExternalId ||
        shipmentOccurrences.get(candidate.shipmentExternalId) !== 1
      ) {
        stats.skipped.invalidContext += 1;
        continue;
      }
      if (!REVENUE_STATUSES.has(candidate.status)) {
        stats.skipped.ineligibleOrder += 1;
        continue;
      }

      const items = this.normalizeOrderItems(candidate.orderItems);
      if (items.length !== 1) {
        stats.skipped.invalidContext += 1;
        continue;
      }
      const item = items[0];
      const variationKey =
        item.variationId === null || item.variationId === undefined
          ? SHIPPING_COST_NO_VARIATION_KEY
          : String(item.variationId);
      const lookupKey = this.buildPlanningLookupKey(
        item.itemId,
        variationKey,
        item.quantity,
      );
      normalized.push({
        shipmentExternalId: candidate.shipmentExternalId,
        providerRevision: candidate.providerRevision,
        dateLastUpdated: candidate.dateLastUpdated,
        item,
        variationKey,
        profileHint: this.hash([
          input.marketplaceAccountId,
          item.itemId,
          variationKey,
          String(item.quantity),
        ]),
        lookupKey,
      });
    }

    if (normalized.length === 0) return { probes: [], stats };

    const planning = await this.repository.findPlanningContext(
      input.marketplaceAccountId,
      normalized.map((candidate) => candidate.item.itemId),
      normalized.map((candidate) => candidate.shipmentExternalId),
    );
    const statesByLookupKey = new Map<
      string,
      ShippingCostPlanningContext["states"]
    >();
    for (const state of planning.states) {
      const lookupKey = this.buildPlanningLookupKey(
        state.externalItemId,
        state.variationKey,
        state.quantity,
      );
      const entries = statesByLookupKey.get(lookupKey) ?? [];
      entries.push(state);
      statesByLookupKey.set(lookupKey, entries);
    }
    const summariesByLookupKey = new Map(
      planning.observationSummaries.map((entry) => [
        this.buildPlanningLookupKey(
          entry.externalItemId,
          entry.variationKey,
          entry.quantity,
        ),
        entry,
      ]),
    );
    const packageValidFromByItemVariation = new Map<string, Date>();
    for (const entry of planning.packages) {
      const packageKey = this.buildPackageLookupKey(
        entry.externalItemId,
        entry.variationKey,
      );
      const current = packageValidFromByItemVariation.get(packageKey);
      if (!current || entry.validFrom > current) {
        packageValidFromByItemVariation.set(packageKey, entry.validFrom);
      }
    }
    const groups = new Map<string, NormalizedPlanningCandidate[]>();
    for (const candidate of normalized) {
      const entries = groups.get(candidate.lookupKey) ?? [];
      entries.push(candidate);
      groups.set(candidate.lookupKey, entries);
    }
    stats.profiles = groups.size;

    const selections: ProfileProbeSelection[] = [];
    for (const [lookupKey, groupCandidates] of groups) {
      const ordered = [...groupCandidates].sort(
        (left, right) =>
          right.dateLastUpdated.getTime() - left.dateLastUpdated.getTime(),
      );
      const available = ordered.filter((candidate) => {
        if (
          planning.observedShipmentIds.has(candidate.shipmentExternalId)
        ) {
          stats.skipped.alreadyObserved += 1;
          return false;
        }
        return true;
      });
      if (available.length === 0) continue;

      const states = statesByLookupKey.get(lookupKey) ?? [];
      const summary = summariesByLookupKey.get(lookupKey);
      const lastCheckedAt = this.latestDate([
        ...states.map((state) => state.updatedAt),
        summary?.lastObservedAt ?? null,
      ]);
      const hasSuspectedChange = states.some(
        (state) =>
          state.candidateCount > 0 ||
          state.activeChangeFingerprint !== null,
      );
      const stableStates = states.filter(
        (state) => state.baselineCents !== null,
      );

      if (hasSuspectedChange) {
        selections.push({
          probes: [
            this.toPlannedProbe(
              available[0],
              "suspected_confirmation",
              1,
            ),
          ],
          reason: "suspected_confirmation",
          lastCheckedAt,
        });
        continue;
      }

      if (stableStates.length === 0) {
        const sampleCount = Math.min(
          SHIPPING_COST_MONITOR_RULE.minimumBaselineSamples,
          summary?.sampleCount ?? 0,
        );
        const samplesNeeded =
          SHIPPING_COST_MONITOR_RULE.minimumBaselineSamples - sampleCount;
        if (samplesNeeded > 0) {
          const probes = available
            .slice(0, samplesNeeded)
            .map((candidate, index) =>
              this.toPlannedProbe(
                candidate,
                "cold_sample",
                sampleCount + index + 1,
              ),
            );
          if (probes.length > 0) {
            selections.push({
              probes,
              reason: "cold_sample",
              lastCheckedAt,
            });
          }
          continue;
        }

        const coldRetryDue =
          lastCheckedAt === null ||
          now.getTime() - lastCheckedAt.getTime() >=
            SHIPPING_COST_MONITOR_RULE.coldRetryTtlMs;
        if (input.source !== "seed" && coldRetryDue) {
          selections.push({
            probes: [
              this.toPlannedProbe(available[0], "cold_retry", 1),
            ],
            reason: "cold_retry",
            lastCheckedAt,
          });
        } else {
          stats.skipped.coldSampleLimit += 1;
        }
        continue;
      }

      if (input.source === "seed") {
        stats.skipped.seedBaselineReady += 1;
        continue;
      }

      const stableLastCheckedAt = this.latestDate(
        stableStates.map((state) => state.updatedAt),
      );
      const reference = available[0];
      const packageChangedAt = this.latestDate([
        packageValidFromByItemVariation.get(
          this.buildPackageLookupKey(
            reference.item.itemId,
            reference.variationKey,
          ),
        ) ?? null,
        packageValidFromByItemVariation.get(
          this.buildPackageLookupKey(
            reference.item.itemId,
            SHIPPING_COST_NO_VARIATION_KEY,
          ),
        ) ?? null,
      ]);
      const packageChanged =
        stableLastCheckedAt !== null &&
        packageChangedAt !== null &&
        packageChangedAt > stableLastCheckedAt;
      if (packageChanged) {
        selections.push({
          probes: [
            this.toPlannedProbe(reference, "package_changed", 1),
          ],
          reason: "package_changed",
          lastCheckedAt: stableLastCheckedAt,
        });
        continue;
      }

      const ttlMs =
        input.source === "audit"
          ? SHIPPING_COST_MONITOR_RULE.auditProbeTtlMs
          : SHIPPING_COST_MONITOR_RULE.stableProbeTtlMs;
      const ttlExpired =
        stableLastCheckedAt === null ||
        now.getTime() - stableLastCheckedAt.getTime() >= ttlMs;
      if (ttlExpired) {
        selections.push({
          probes: [this.toPlannedProbe(reference, "ttl_expired", 1)],
          reason: "ttl_expired",
          lastCheckedAt: stableLastCheckedAt,
        });
      } else {
        stats.skipped.stableWithinTtl += 1;
      }
    }

    selections.sort((left, right) => {
      const reasonDifference =
        this.probeReasonPriority(left.reason) -
        this.probeReasonPriority(right.reason);
      if (reasonDifference !== 0) return reasonDifference;
      return (
        (left.lastCheckedAt?.getTime() ?? 0) -
        (right.lastCheckedAt?.getTime() ?? 0)
      );
    });

    const passLimit = this.resolvePassLimit(input.source);
    const probes: PlannedShippingCostProbe[] = [];
    for (const selection of selections) {
      if (probes.length + selection.probes.length > passLimit) {
        stats.deferredByPassLimit += selection.probes.length;
        continue;
      }
      probes.push(...selection.probes);
    }
    stats.selected = probes.length;
    return { probes, stats };
  }

  async prepareShipmentProbe(
    input: PrepareShippingCostProbeInput,
  ): Promise<PreparedShippingCostProbe> {
    const rows = await this.repository.findLocalOrdersByShipmentId(
      input.marketplaceAccountId,
      input.shipmentExternalId,
    );
    if (rows.length === 0) {
      return {
        shouldProbe: true,
        skipReason: null,
        knownContext: null,
        profileHint: null,
      };
    }
    if (rows.length !== 1 || !REVENUE_STATUSES.has(rows[0].status)) {
      return {
        shouldProbe: false,
        skipReason:
          rows.length !== 1
            ? "local_multi_order_shipment"
            : "local_order_not_revenue_eligible",
        knownContext: null,
        profileHint: null,
      };
    }

    const orderItems = this.normalizeOrderItems(rows[0].orderItems);
    if (orderItems.length !== 1) {
      return {
        shouldProbe: false,
        skipReason: "local_multi_item_shipment",
        knownContext: null,
        profileHint: null,
      };
    }

    const candidate: ShippingCostReconcileCandidate = {
      shipmentExternalId: input.shipmentExternalId,
      orderExternalId: rows[0].externalId,
      status: rows[0].status,
      orderItems,
      dateCreated: rows[0].dateCreated,
      dateClosed: rows[0].dateClosed,
      dateLastUpdated: rows[0].dateLastUpdated,
    };
    const normalizedItem: NormalizedShipmentItem = {
      externalItemId: orderItems[0].itemId,
      variationId:
        orderItems[0].variationId === null ||
        orderItems[0].variationId === undefined
          ? null
          : String(orderItems[0].variationId),
      quantity: orderItems[0].quantity,
      orderExternalId: rows[0].externalId,
      dimensions: null,
    };
    const knownContext: KnownShipmentEvidenceContext = {
      items: [normalizedItem],
    };
    const reusableKnownContext = input.allowLocalItems ? knownContext : null;
    const profileHint = this.hash([
      input.marketplaceAccountId,
      normalizedItem.externalItemId,
      normalizedItem.variationId ?? SHIPPING_COST_NO_VARIATION_KEY,
      String(normalizedItem.quantity),
    ]);
    const planning = await this.repository.findPlanningContext(
      input.marketplaceAccountId,
      [normalizedItem.externalItemId],
      [input.shipmentExternalId],
    );

    if (planning.observedShipmentIds.has(input.shipmentExternalId)) {
      return {
        shouldProbe: false,
        skipReason: "shipment_already_observed",
        knownContext: reusableKnownContext,
        profileHint,
      };
    }

    if (!input.force && input.plannedAt) {
      const plannedAt = input.plannedAt;
      const lookupKey = this.buildPlanningLookupKey(
        normalizedItem.externalItemId,
        normalizedItem.variationId ?? SHIPPING_COST_NO_VARIATION_KEY,
        normalizedItem.quantity,
      );
      const supersededByStableProbe = planning.states.some(
        (state) =>
          this.buildPlanningLookupKey(
            state.externalItemId,
            state.variationKey,
            state.quantity,
          ) === lookupKey &&
          state.baselineCents !== null &&
          state.candidateCount === 0 &&
          state.activeChangeFingerprint === null &&
          state.updatedAt > plannedAt,
      );
      if (supersededByStableProbe) {
        return {
          shouldProbe: false,
          skipReason: "profile_probe_superseded",
          knownContext: reusableKnownContext,
          profileHint,
        };
      }
    }

    if (!input.force && !input.plannedAt) {
      const plan = await this.planShipmentReconciles({
        marketplaceAccountId: input.marketplaceAccountId,
        source: input.source,
        candidates: [candidate],
      });
      if (plan.probes.length === 0) {
        return {
          shouldProbe: false,
          skipReason: "profile_not_due",
          knownContext: reusableKnownContext,
          profileHint,
        };
      }
    }

    return {
      shouldProbe: true,
      skipReason: null,
      knownContext: reusableKnownContext,
      profileHint,
    };
  }

  async recordShipmentEvidence(
    input: RecordShipmentEvidenceInput,
  ): Promise<ShippingCostProcessingResult[]> {
    const { evidence } = input;
    if (evidence.items.length === 0) return [];

    const orderIds = evidence.items.map((item) => item.orderExternalId);
    const orders = await this.repository.findOrderContexts(
      input.marketplaceAccountId,
      orderIds,
    );
    for (const orderId of new Set(orderIds)) {
      if (!orders.has(orderId)) {
        throw new ShippingCostOrderPendingError(orderId);
      }
    }

    const payerClass = this.resolvePayerClass(
      evidence.sellerCostAuthoritative,
      evidence.sellerCostCents,
      evidence.receiverCostCents,
    );
    const discountSignature = this.hashDiscounts(evidence.sellerDiscounts);
    const isSingleItemShipment = evidence.items.length === 1;
    const results: ShippingCostProcessingResult[] = [];

    for (const shipmentItem of evidence.items) {
      const order = orders.get(shipmentItem.orderExternalId);
      if (!order) {
        throw new ShippingCostOrderPendingError(shipmentItem.orderExternalId);
      }

      const dimensions = shipmentItem.dimensions ?? evidence.dimensions;
      const variationKey =
        shipmentItem.variationId ?? SHIPPING_COST_NO_VARIATION_KEY;
      const packageSnapshotId = dimensions
        ? (
            await this.repository.upsertPackageSnapshot({
              marketplaceAccountId: input.marketplaceAccountId,
              userId: input.userId,
              marketplace: input.marketplace,
              externalItemId: shipmentItem.externalItemId,
              variationKey,
              dimensions,
              source: ShippingPackageSource.SHIPMENT_REPORTED,
              contentHash: this.hashDimensions(dimensions),
              observedAt:
                evidence.providerLastUpdatedAt ??
                evidence.providerCreatedAt ??
                order.dateClosed ??
                order.dateCreated,
              captureReason: input.source.toLowerCase(),
              shipmentExternalId: evidence.shipmentExternalId,
            })
          ).id
        : null;

      const eligibility = this.resolveEligibility({
        isSingleItemShipment,
        sellerCostAuthoritative: evidence.sellerCostAuthoritative,
        sellerCostCents: evidence.sellerCostCents,
        payerClass,
        order,
        shipmentStatus: evidence.status,
        logisticMode: evidence.logisticMode,
        logisticType: evidence.logisticType,
      });
      const saleAt = order.dateClosed ?? order.dateCreated;
      const monitorKey = this.hash([
        input.marketplaceAccountId,
        shipmentItem.externalItemId,
        variationKey,
        evidence.logisticMode ?? "unknown",
        evidence.logisticType ?? "unknown",
        String(shipmentItem.quantity),
        payerClass,
      ]);
      const observation: ShippingCostObservationWrite = {
        marketplaceAccountId: input.marketplaceAccountId,
        userId: input.userId,
        marketplace: input.marketplace,
        monitorKey,
        shipmentExternalId: evidence.shipmentExternalId,
        orderExternalId: shipmentItem.orderExternalId,
        externalItemId: shipmentItem.externalItemId,
        variationKey,
        quantity: shipmentItem.quantity,
        shipmentStatus: evidence.status,
        shipmentSubstatus: evidence.substatus,
        logisticMode: evidence.logisticMode,
        logisticType: evidence.logisticType,
        logisticDirection: evidence.logisticDirection,
        payerClass,
        sellerCostCents: evidence.sellerCostCents,
        receiverCostCents: evidence.receiverCostCents,
        grossCostCents: evidence.grossCostCents,
        sellerDiscountSignature: discountSignature,
        contentHash: this.hash([
          evidence.shipmentExternalId,
          shipmentItem.orderExternalId,
          shipmentItem.externalItemId,
          variationKey,
          String(shipmentItem.quantity),
          evidence.status ?? "",
          evidence.substatus ?? "",
          evidence.logisticMode ?? "",
          evidence.logisticType ?? "",
          payerClass,
          String(evidence.sellerCostCents ?? ""),
          String(evidence.receiverCostCents ?? ""),
          String(evidence.grossCostCents ?? ""),
          discountSignature ?? "",
          packageSnapshotId ?? "",
          evidence.providerLastUpdatedAt?.toISOString() ?? "",
        ]),
        eligibility: eligibility.value,
        ineligibilityReason: eligibility.reason,
        source: input.source,
        providerCreatedAt: evidence.providerCreatedAt,
        providerLastUpdatedAt: evidence.providerLastUpdatedAt,
        saleAt,
        packageSnapshotId,
      };
      const saved = await this.repository.upsertObservation(observation);
      if (!saved.shouldProcess) {
        results.push({
          outcome: "duplicate",
          eventChanged: false,
          eventId: null,
        });
        continue;
      }

      const processed = await this.repository.processObservationAtomically(
        saved.id,
        (context) => this.detector.evaluate(context),
      );
      results.push(processed);
    }

    if (results.some((result) => result.eventChanged)) {
      await this.invalidateUserCaches(input.userId);
    }
    return results;
  }

  async recordListingPackage(input: RecordListingPackageInput): Promise<void> {
    const variationKey = input.variationKey ?? SHIPPING_COST_NO_VARIATION_KEY;
    await this.repository.upsertPackageSnapshot({
      ...input,
      variationKey,
      source: ShippingPackageSource.LISTING_REGISTERED,
      contentHash: this.hashDimensions(input.dimensions),
      shipmentExternalId: null,
    });
  }

  async recordListingPackages(
    account: {
      id: string;
      userId: string;
      marketplace: RecordListingPackageInput["marketplace"];
    },
    items: NormalizedItem[],
    observedAt: Date,
    captureReason: string,
  ): Promise<void> {
    for (const item of items) {
      if (!item.listingPackage) continue;
      await this.recordListingPackage({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace: account.marketplace,
        externalItemId: item.externalId,
        variationKey: null,
        dimensions: item.listingPackage,
        observedAt,
        captureReason,
      });
    }
  }

  async updateReviewStatus(
    ownerUserId: string,
    eventId: string,
    reviewerUserId: string,
    reviewStatus: ShippingCostReviewStatus,
  ): Promise<ShippingCostEventListRecord | null> {
    const event = await this.repository.updateReviewStatus(
      ownerUserId,
      eventId,
      reviewerUserId,
      reviewStatus,
    );
    if (event) await this.invalidateUserCaches(ownerUserId);
    return event;
  }

  private resolvePayerClass(
    authoritative: boolean,
    sellerCostCents: number | null,
    receiverCostCents: number | null,
  ): ShippingCostPayerClass {
    if (!authoritative || sellerCostCents === null) {
      return ShippingCostPayerClass.UNKNOWN;
    }
    if (receiverCostCents === null) {
      return ShippingCostPayerClass.UNKNOWN;
    }
    // Na v1 qualquer participação do comprador é excluída: o valor pode
    // variar por destino e produzir falsos positivos mesmo quando o vendedor
    // também arca com uma parcela.
    if (receiverCostCents > 0) {
      return ShippingCostPayerClass.BUYER;
    }
    return ShippingCostPayerClass.SELLER;
  }

  private resolveEligibility(input: {
    isSingleItemShipment: boolean;
    sellerCostAuthoritative: boolean;
    sellerCostCents: number | null;
    payerClass: ShippingCostPayerClass;
    order: ShippingCostOrderContext;
    shipmentStatus: string | null;
    logisticMode: string | null;
    logisticType: string | null;
  }): {
    value: ShippingCostObservationEligibility;
    reason: string | null;
  } {
    let reason: string | null = null;
    if (!input.isSingleItemShipment) reason = "multi_item_shipment";
    else if (!input.sellerCostAuthoritative || input.sellerCostCents === null) {
      reason = "seller_cost_unavailable";
    } else if (input.payerClass !== ShippingCostPayerClass.SELLER) {
      reason = "buyer_or_unknown_payer";
    } else if (!REVENUE_STATUSES.has(input.order.status)) {
      reason = "order_not_revenue_eligible";
    } else if (
      input.shipmentStatus &&
      CANCELLED_SHIPMENT_STATUSES.has(input.shipmentStatus.toLowerCase())
    ) {
      reason = "shipment_cancelled";
    } else if (!input.logisticMode || !input.logisticType) {
      reason = "logistics_unavailable";
    }

    return {
      value: reason
        ? ShippingCostObservationEligibility.INELIGIBLE
        : ShippingCostObservationEligibility.ELIGIBLE,
      reason,
    };
  }

  private hashDimensions(dimensions: NormalizedPackageDimensions): string {
    return this.hash([
      String(dimensions.heightMm ?? ""),
      String(dimensions.widthMm ?? ""),
      String(dimensions.lengthMm ?? ""),
      String(dimensions.weightGrams ?? ""),
    ]);
  }

  private hashDiscounts(
    discounts: NormalizedShipmentDiscount[],
  ): string | null {
    if (discounts.length === 0) return null;
    const canonical = [...discounts]
      .map((discount) => ({
        type: discount.type,
        rate: discount.rate,
        promotedAmountCents: discount.promotedAmountCents,
      }))
      .sort((left, right) =>
        JSON.stringify(left).localeCompare(JSON.stringify(right)),
      );
    return this.hash([JSON.stringify(canonical)]);
  }

  private hash(parts: string[]): string {
    return createHash("sha256").update(parts.join("\u001f")).digest("hex");
  }

  private normalizeOrderItems(value: unknown): OrderItem[] {
    if (!Array.isArray(value)) return [];
    const items: OrderItem[] = [];
    for (const entry of value) {
      if (!entry || typeof entry !== "object") return [];
      const item = entry as Partial<OrderItem>;
      const quantity = Number(item.quantity);
      if (
        typeof item.itemId !== "string" ||
        item.itemId.trim().length === 0 ||
        !Number.isFinite(quantity) ||
        quantity <= 0
      ) {
        return [];
      }
      items.push({
        ...item,
        itemId: item.itemId,
        title: typeof item.title === "string" ? item.title : item.itemId,
        quantity: Math.max(1, Math.trunc(quantity)),
        unitPrice: Number.isFinite(Number(item.unitPrice))
          ? Number(item.unitPrice)
          : 0,
      });
    }
    return items;
  }

  private toPlannedProbe(
    candidate: NormalizedPlanningCandidate,
    reason: ShippingCostProbeReason,
    sampleOrdinal: number,
  ): PlannedShippingCostProbe {
    return {
      shipmentExternalId: candidate.shipmentExternalId,
      providerRevision: candidate.providerRevision,
      profileHint: candidate.profileHint,
      sampleOrdinal,
      reason,
    };
  }

  private buildPlanningLookupKey(
    externalItemId: string,
    variationKey: string,
    quantity: number,
  ): string {
    return [externalItemId, variationKey, String(quantity)].join(
      PROFILE_SEPARATOR,
    );
  }

  private buildPackageLookupKey(
    externalItemId: string,
    variationKey: string,
  ): string {
    return [externalItemId, variationKey].join(PROFILE_SEPARATOR);
  }

  private latestDate(values: Array<Date | null>): Date | null {
    return values.reduce<Date | null>(
      (latest, value) =>
        value && (!latest || value > latest) ? value : latest,
      null,
    );
  }

  private probeReasonPriority(reason: ShippingCostProbeReason): number {
    return {
      suspected_confirmation: 0,
      package_changed: 1,
      cold_sample: 2,
      cold_retry: 3,
      ttl_expired: 4,
    }[reason];
  }

  private resolvePassLimit(source: ShippingCostProbeSource): number {
    if (source === "audit") {
      return SHIPPING_COST_MONITOR_RULE.maxAuditProbesPerPass;
    }
    if (source === "seed") {
      return SHIPPING_COST_MONITOR_RULE.maxSeedProbesPerPass;
    }
    if (source === "orders_reconcile") {
      return SHIPPING_COST_MONITOR_RULE.maxRecentProbesPerPass;
    }
    return 1;
  }

  private async invalidateUserCaches(userId: string): Promise<void> {
    await Promise.all([
      this.cacheService.delPattern(`dashboard:${userId}:*`),
      this.cacheService.delPattern(`shipping-cost-monitoring:${userId}:*`),
    ]);
  }
}

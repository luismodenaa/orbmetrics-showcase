import { BadRequestException, Injectable } from "@nestjs/common";
import { subDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import {
  MarketplaceAccountScopeService,
  ShippingCostMonitoringRepository,
  SHIPPING_COST_NO_VARIATION_KEY,
  type ShippingCostEventDetailRecord,
  type ShippingCostEventListRecord,
  type ShippingCostMonitoringHistoryGroup,
  type ShippingCostMonitoringHistoryPoint,
} from "@orbmetrics/core";
import type { ListingPackageSnapshot } from "@prisma/client";
import type { FilterShippingCostEventsDto } from "./dto/filter-shipping-cost-events.dto";
import type { FilterShippingCostSummaryDto } from "./dto/filter-shipping-cost-summary.dto";

@Injectable()
export class ShippingCostMonitoringQuery {
  constructor(
    private readonly repository: ShippingCostMonitoringRepository,
    private readonly scopeService: MarketplaceAccountScopeService,
  ) {}

  async list(
    userId: string,
    timezone: string,
    filters: FilterShippingCostEventsDto,
  ) {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const range = this.resolveRange(filters, timezone);
    const page = await this.repository.listEvents(userId, {
      accountIds,
      ...range,
      systemStatus: filters.systemStatus,
      direction: filters.direction,
      reviewStatus: filters.reviewStatus,
      search: filters.search?.trim() || undefined,
      page: filters.page,
      pageSize: filters.pageSize,
    });

    return {
      items: page.items.map((event) => this.toListItem(event)),
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
    };
  }

  async summary(
    userId: string,
    timezone: string,
    filters: FilterShippingCostSummaryDto,
  ) {
    const accountIds = await this.scopeService.resolve(userId, filters);
    const range = this.resolveRange(filters, timezone);
    const scope = {
      accountIds,
      ...range,
    };
    const [summary, groups] = await Promise.all([
      this.repository.getMonitoringSummary(userId, scope),
      this.repository.getMonitoringHistory(userId, scope),
    ]);
    return {
      ...summary,
      history: this.toHistory(groups, range, timezone),
    };
  }

  async detail(userId: string, eventId: string) {
    const event = await this.repository.findEventDetail(userId, eventId);
    return event ? this.toDetail(event) : null;
  }

  toListItem(event: ShippingCostEventListRecord) {
    return {
      id: event.id,
      marketplace: event.marketplace,
      marketplaceAccountId: event.marketplaceAccountId,
      externalItemId: event.externalItemId,
      variationKey:
        event.variationKey === SHIPPING_COST_NO_VARIATION_KEY
          ? null
          : event.variationKey,
      itemTitle: event.itemTitle,
      itemSku: event.itemSku,
      itemThumbnail: event.itemThumbnail,
      itemPermalink: event.itemPermalink,
      logisticMode: event.logisticMode,
      logisticType: event.logisticType,
      quantity: event.quantity,
      direction: event.direction,
      systemStatus: event.systemStatus,
      reviewStatus: event.reviewStatus,
      previousCostCents: event.previousCostCents,
      currentCostCents: event.currentCostCents,
      differenceCents: event.differenceCents,
      differencePercent:
        event.previousCostCents === 0
          ? null
          : Math.round(
              (event.differenceCents / event.previousCostCents) *
                10_000,
            ) / 100,
      causeHint: event.causeHint,
      detectedAt: event.detectedAt,
      confirmedAt: event.confirmedAt,
      estimatedMonthlyUnits: event.estimatedMonthlyUnits,
      estimatedMonthlyImpactCents: event.estimatedMonthlyImpactCents,
      estimateWindowFrom: event.estimateWindowFrom,
      estimateWindowTo: event.estimateWindowTo,
      previousPackage: this.toPackage(event.previousPackageSnapshot),
      currentPackage: this.toPackage(event.currentPackageSnapshot),
      evidenceCount: event._count.evidence,
    };
  }

  private toDetail(event: ShippingCostEventDetailRecord) {
    return {
      ...this.toListItem({
        ...event,
        _count: { evidence: event.evidence.length },
      }),
      baselineCostCents: event.monitorState.baselineCents,
      baselineSampleSize: event.monitorState.baselineSampleSize,
      ruleVersion: event.ruleVersion,
      reviewedAt: event.reviewedAt,
      evidences: event.evidence.map((link) => ({
        id: link.id,
        role: link.role,
        shipmentExternalId: link.observation.shipmentExternalId,
        orderExternalId: link.observation.orderExternalId,
        saleAt: link.observation.saleAt,
        sellerCostCents: link.observation.sellerCostCents,
        receiverCostCents: link.observation.receiverCostCents,
        grossCostCents: link.observation.grossCostCents,
        quantity: link.observation.quantity,
        logisticMode: link.observation.logisticMode,
        logisticType: link.observation.logisticType,
        eligible: link.observation.eligibility === "ELIGIBLE",
        exclusionReason: link.observation.ineligibilityReason,
        package: this.toPackage(link.observation.packageSnapshot),
      })),
    };
  }

  private toHistory(
    groups: ShippingCostMonitoringHistoryGroup[],
    range: { dateFrom: Date; dateTo: Date },
    timezone: string,
  ): ShippingCostMonitoringHistoryPoint[] {
    const fromKey = formatInTimeZone(range.dateFrom, timezone, "yyyy-MM-dd");
    const toKey = formatInTimeZone(range.dateTo, timezone, "yyyy-MM-dd");
    const points = new Map<string, ShippingCostMonitoringHistoryPoint>();
    // UTC aqui enumera rótulos civis, sem reinterpretar os timestamps de
    // detecção nem perder/repetir dias quando o timezone muda de offset.
    const day = new Date(`${fromKey}T00:00:00.000Z`);
    const lastDay = new Date(`${toKey}T00:00:00.000Z`);
    while (day <= lastDay) {
      const date = day.toISOString().slice(0, 10);
      points.set(date, {
        date,
        confirmedIncreases: 0,
        confirmedDecreases: 0,
        suspectedCount: 0,
      });
      day.setUTCDate(day.getUTCDate() + 1);
    }

    for (const group of groups) {
      const date = formatInTimeZone(group.detectedAt, timezone, "yyyy-MM-dd");
      const point = points.get(date);
      if (!point) continue;
      if (group.systemStatus === "SUSPECTED") {
        point.suspectedCount += group.count;
      } else if (group.systemStatus === "CONFIRMED") {
        if (group.direction === "INCREASE") {
          point.confirmedIncreases += group.count;
        } else {
          point.confirmedDecreases += group.count;
        }
      }
    }
    return [...points.values()];
  }

  private resolveRange(
    filters: FilterShippingCostEventsDto | FilterShippingCostSummaryDto,
    timezone: string,
  ): { dateFrom: Date; dateTo: Date } {
    const today = formatInTimeZone(new Date(), timezone, "yyyy-MM-dd");
    const defaultFrom = formatInTimeZone(
      subDays(fromZonedTime(`${today}T12:00:00`, timezone), 29),
      timezone,
      "yyyy-MM-dd",
    );
    const fromKey = filters.dateFrom ?? defaultFrom;
    const toKey = filters.dateTo ?? today;
    this.assertCivilDate(fromKey, "dateFrom");
    this.assertCivilDate(toKey, "dateTo");

    const dateFrom = fromZonedTime(`${fromKey}T00:00:00`, timezone);
    const dateTo = fromZonedTime(`${toKey}T23:59:59.999`, timezone);
    if (dateFrom > dateTo) {
      throw new BadRequestException(
        "dateFrom deve ser menor ou igual a dateTo",
      );
    }
    const days = Math.ceil(
      (dateTo.getTime() - dateFrom.getTime()) / 86_400_000,
    );
    if (days > 180) {
      throw new BadRequestException(
        "O período máximo do monitoramento é de 180 dias",
      );
    }
    return { dateFrom, dateTo };
  }

  private assertCivilDate(value: string, field: string): void {
    const parsed = new Date(`${value}T12:00:00.000Z`);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value
    ) {
      throw new BadRequestException(`${field} inválido`);
    }
  }

  private toPackage(snapshot: ListingPackageSnapshot | null) {
    if (!snapshot) return null;
    return {
      id: snapshot.id,
      source: snapshot.source,
      heightMm: snapshot.heightMm,
      widthMm: snapshot.widthMm,
      lengthMm: snapshot.lengthMm,
      weightGrams: snapshot.weightGrams,
      validFrom: snapshot.validFrom,
      validTo: snapshot.validTo,
      lastObservedAt: snapshot.lastObservedAt,
      shipmentExternalId: snapshot.shipmentExternalId,
    };
  }
}

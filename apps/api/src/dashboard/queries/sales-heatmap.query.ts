import { Injectable } from "@nestjs/common";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { getDay, getHours, differenceInDays } from "date-fns";
import { OrderRepository } from "@orbmetrics/core";
import {
  DashboardFilters,
  SalesHeatmapCell,
  SalesHeatmapResult,
} from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";
import { resolveFiltersDateRange } from "@orbmetrics/core/dashboard-analytics/dashboard.helpers";

@Injectable()
export class SalesHeatmapQuery {
  constructor(private readonly orderRepository: OrderRepository) {}

  async execute(
    userId: string,
    filters: DashboardFilters,
  ): Promise<SalesHeatmapResult> {
    const tz = filters.timezone ?? "UTC";
    const { dateFrom, dateTo } = resolveFiltersDateRange(filters);

    const fromStr = dateFrom.toISOString().slice(0, 10);
    const toStr = dateTo.toISOString().slice(0, 10);

    const from = fromZonedTime(fromStr + "T00:00:00", tz);
    const to = fromZonedTime(toStr + "T23:59:59.999", tz);

    const accountIds = filters.accountIds;
    const orders = await this.orderRepository.findCreatedDatesForHeatmap(
      userId,
      from,
      to,
      filters.marketplace,
      accountIds,
    );

    const EMPTY_RESULT: SalesHeatmapResult = {
      cells: [],
      totalOrders: 0,
      avgDailyOrders: 0,
      bestDay: 1,
      bestHourStart: 9,
      bestHourEnd: 15,
      isAveraged: false,
    };

    if (orders.length === 0) return EMPTY_RESULT;

    // Build 7×24 raw count matrix: matrix[dayOfWeek][hour]
    const matrix: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0));

    for (const order of orders) {
      const local = toZonedTime(order.dateCreated, tz);
      const dow = getDay(local);
      const hr = getHours(local);
      matrix[dow][hr]++;
    }

    // Count how many times each weekday appears in the period
    const weekdayCounts: number[] = new Array(7).fill(0);
    const periodStart = new Date(fromStr + "T00:00:00.000Z");
    const periodEnd = new Date(toStr + "T00:00:00.000Z");

    const cursor = new Date(periodStart);
    while (cursor <= periodEnd) {
      weekdayCounts[cursor.getUTCDay()]++;
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const periodDays =
      differenceInDays(
        new Date(toStr + "T00:00:00.000Z"),
        new Date(fromStr + "T00:00:00.000Z"),
      ) + 1;

    const isAveraged = periodDays > 7;

    // Build cells array (all 168 cells, including zeroes)
    const cells: SalesHeatmapCell[] = [];
    for (let dow = 0; dow < 7; dow++) {
      for (let hr = 0; hr < 24; hr++) {
        const raw = matrix[dow][hr];
        let value: number;
        if (isAveraged) {
          const occurrences = weekdayCounts[dow];
          value = occurrences > 0 ? Math.round((raw / occurrences) * 10) / 10 : 0;
        } else {
          value = raw;
        }
        cells.push({ dayOfWeek: dow, hour: hr, orders: value });
      }
    }

    // Best day: dayOfWeek with the highest total across all hours
    const dayTotals: number[] = new Array(7).fill(0);
    for (let dow = 0; dow < 7; dow++) {
      for (let hr = 0; hr < 24; hr++) {
        dayTotals[dow] += matrix[dow][hr];
      }
    }
    const bestDay = dayTotals.reduce(
      (best, total, dow) => (total > dayTotals[best] ? dow : best),
      0,
    );

    // Best 6-hour sliding window (wrapping around midnight) with highest total order sum
    // Uses raw matrix counts (not averaged) for window comparison
    const hourTotals: number[] = new Array(24).fill(0);
    for (let hr = 0; hr < 24; hr++) {
      for (let dow = 0; dow < 7; dow++) {
        hourTotals[hr] += matrix[dow][hr];
      }
    }

    let bestWindowSum = -1;
    let bestHourStart = 9;
    for (let start = 0; start < 24; start++) {
      let windowSum = 0;
      for (let offset = 0; offset < 6; offset++) {
        windowSum += hourTotals[(start + offset) % 24];
      }
      if (windowSum > bestWindowSum) {
        bestWindowSum = windowSum;
        bestHourStart = start;
      }
    }

    const bestHourEnd = (bestHourStart + 6) % 24;
    const totalOrders = orders.length;
    const avgDailyOrders = Math.round((totalOrders / periodDays) * 10) / 10;

    return {
      cells,
      totalOrders,
      avgDailyOrders,
      bestDay,
      bestHourStart,
      bestHourEnd,
      isAveraged,
    };
  }
}

import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { SYNC_QUEUES } from "@orbmetrics/core";
import type { ShipmentReconcileJobData } from "../sync-job.types";
import {
  SHIPMENT_ORDER_PENDING_CONFIG,
  SYNC_BACKPRESSURE_LIMITS,
  SYNC_QUEUE_BACKOFF_MS,
} from "../sync-timing.config";

const SHIPMENT_RECONCILE_BULK_SIZE = 250;
const SHIPMENT_RECONCILE_PRIORITY = {
  webhook: 1,
  orders_reconcile: 5,
  audit: 10,
  seed: 20,
} as const;
const SHIPMENT_RECONCILE_COMPLETED_RETENTION = {
  age: 2 * 24 * 60 * 60,
  count: 50_000,
} as const;
const SHIPMENT_RECONCILE_FAILED_RETENTION = {
  age: 7 * 24 * 60 * 60,
  count: 10_000,
} as const;

export function buildShippingCostReconcileJobId(
  data: ShipmentReconcileJobData,
  now = new Date(),
): string {
  if (
    data.pendingOrderExternalId &&
    data.pendingCheckCount !== undefined
  ) {
    const digest = createHash("sha256")
      .update(
        [
          data.marketplaceAccountId,
          data.shipmentExternalId,
          data.pendingOrderExternalId,
          data.pendingCheckCount,
        ].join("\u001f"),
      )
      .digest("hex")
      .slice(0, 32);
    return `shipping-cost-pending-${digest}`;
  }
  const revision = data.manualFailureId
    ? `manual-failure:${data.manualFailureId}`
    : data.profileHint && data.plannedAt
      ? data.probeReason === "suspected_confirmation"
        ? [
            `profile:${data.profileHint}`,
            "suspected",
            data.shipmentExternalId,
            data.providerRevision ?? data.plannedAt,
          ].join(":")
        : [
            `profile:${data.profileHint}`,
            `reason:${data.probeReason ?? "unspecified"}`,
            `sample:${data.profileSampleOrdinal ?? 1}`,
            `utc-day-${data.plannedAt.slice(0, 10)}`,
          ].join(":")
      : (data.providerRevision ??
        data.providerDeliveryId ??
        `minute-${Math.floor(now.getTime() / 60_000)}`);
  const digest = createHash("sha256")
    .update(
      [
        data.marketplaceAccountId,
        data.profileHint ? "profile-probe" : data.shipmentExternalId,
        revision,
      ].join("\u001f"),
    )
    .digest("hex")
    .slice(0, 32);
  return `shipping-cost-${digest}`;
}

@Injectable()
export class ShippingCostMonitoringQueueService {
  constructor(
    @InjectQueue(SYNC_QUEUES.SHIPMENTS_RECONCILE)
    private readonly queue: Queue<ShipmentReconcileJobData>,
  ) {}

  async enqueue(
    data: ShipmentReconcileJobData,
    options?: { delayMs?: number },
  ): Promise<void> {
    const pressureDelay = await this.resolvePressureDelay();
    const now = new Date();
    await this.queue.add(SYNC_QUEUES.SHIPMENTS_RECONCILE, data, {
      jobId: buildShippingCostReconcileJobId(data, now),
      attempts: 5,
      backoff: {
        type: "exponential",
        delay: SYNC_QUEUE_BACKOFF_MS.shipmentsReconcile,
      },
      removeOnComplete: SHIPMENT_RECONCILE_COMPLETED_RETENTION,
      removeOnFail: SHIPMENT_RECONCILE_FAILED_RETENTION,
      priority: SHIPMENT_RECONCILE_PRIORITY[data.source],
      delay: Math.max(
        options?.delayMs ?? 0,
        pressureDelay,
        data.source === "seed" ? 120_000 : 0,
      ),
    });
  }

  async enqueueMany(jobs: ShipmentReconcileJobData[]): Promise<void> {
    const now = new Date();
    const unique = new Map(
      jobs
        .filter((job) => job.shipmentExternalId.trim().length > 0)
        .map((job) => [
          buildShippingCostReconcileJobId(job, now),
          job,
        ]),
    );
    if (unique.size === 0) return;

    const pressureDelay = await this.resolvePressureDelay();
    const entries = [...unique.entries()].map(
      ([jobId, data], index) => ({
        name: SYNC_QUEUES.SHIPMENTS_RECONCILE,
        data,
        opts: {
          jobId,
          attempts: 5,
          backoff: {
            type: "exponential" as const,
            delay: SYNC_QUEUE_BACKOFF_MS.shipmentsReconcile,
          },
          removeOnComplete: SHIPMENT_RECONCILE_COMPLETED_RETENTION,
          removeOnFail: SHIPMENT_RECONCILE_FAILED_RETENTION,
          priority: SHIPMENT_RECONCILE_PRIORITY[data.source],
          delay:
            pressureDelay +
            (data.source === "seed" ? 120_000 : 0) +
            Math.min(index * 100, 30_000),
        },
      }),
    );
    for (
      let offset = 0;
      offset < entries.length;
      offset += SHIPMENT_RECONCILE_BULK_SIZE
    ) {
      await this.queue.addBulk(
        entries.slice(offset, offset + SHIPMENT_RECONCILE_BULK_SIZE),
      );
    }
  }

  async enqueuePendingCheck(input: {
    orderExternalId: string;
    firstSeenAt: Date;
    checkCount: number;
    marketplaceAccountId: string;
    marketplace: ShipmentReconcileJobData["marketplace"];
    shipmentExternalId: string;
    source: ShipmentReconcileJobData["source"];
  }): Promise<void> {
    if (
      !Number.isInteger(input.checkCount) ||
      input.checkCount < 1 ||
      input.checkCount > SHIPMENT_ORDER_PENDING_CONFIG.maxChecks ||
      !Number.isFinite(input.firstSeenAt.getTime())
    ) {
      throw new Error("Invalid shipment pending check schedule");
    }
    const data: ShipmentReconcileJobData = {
      marketplaceAccountId: input.marketplaceAccountId,
      marketplace: input.marketplace,
      shipmentExternalId: input.shipmentExternalId,
      source: input.source,
      pendingOrderExternalId: input.orderExternalId,
      pendingFirstSeenAt: input.firstSeenAt.toISOString(),
      pendingCheckCount: input.checkCount,
    };
    const nextCheckAt = new Date(
      input.firstSeenAt.getTime() +
        input.checkCount * SHIPMENT_ORDER_PENDING_CONFIG.intervalMs,
    );
    await this.queue.add(SYNC_QUEUES.SHIPMENTS_RECONCILE, data, {
      jobId: buildShippingCostReconcileJobId(data),
      attempts: 5,
      backoff: {
        type: "exponential",
        delay: SYNC_QUEUE_BACKOFF_MS.shipmentsReconcile,
      },
      delay: Math.max(0, nextCheckAt.getTime() - Date.now()),
      priority: 2,
      removeOnComplete: SHIPMENT_RECONCILE_COMPLETED_RETENTION,
      removeOnFail: SHIPMENT_RECONCILE_FAILED_RETENTION,
    });
  }

  private async resolvePressureDelay(): Promise<number> {
    const counts = await this.queue.getJobCounts(
      "active",
      "waiting",
      "prioritized",
      "delayed",
    );
    const pending =
      (counts.active ?? 0) +
      (counts.waiting ?? 0) +
      (counts.prioritized ?? 0) +
      (counts.delayed ?? 0);
    const excess = Math.max(
      0,
      pending - SYNC_BACKPRESSURE_LIMITS.shipmentsReconcile,
    );
    return Math.min(excess * 250, 60_000);
  }
}

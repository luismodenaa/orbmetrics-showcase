import { Injectable } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { createHash } from "node:crypto";
import { Queue } from "bullmq";
import {
  ORDER_REVENUE_STATUSES,
  SYNC_QUEUES,
  type NormalizedOrder,
} from "@orbmetrics/core";
import type { SaleNotificationJobData } from "../sync-job.types";
import { SYNC_QUEUE_BACKOFF_MS } from "../sync-timing.config";

const SALE_NOTIFICATION_BACKSTOP_MAX_AGE_MS = 2 * 60 * 60 * 1000;

@Injectable()
export class SaleNotificationQueueService {
  constructor(
    @InjectQueue(SYNC_QUEUES.SALE_NOTIFICATIONS)
    private readonly queue: Queue<SaleNotificationJobData>,
  ) {}

  async enqueueRecentConfirmedSales(
    userId: string,
    marketplaceAccountId: string,
    orders: NormalizedOrder[],
  ): Promise<void> {
    if (process.env.WEB_PUSH_ENABLED !== "true") return;
    const minimumSaleAt = Date.now() - SALE_NOTIFICATION_BACKSTOP_MAX_AGE_MS;

    for (const order of orders) {
      const saleAt = order.dateClosed ?? order.dateCreated;
      if (
        !(ORDER_REVENUE_STATUSES as readonly string[]).includes(order.status) ||
        saleAt.getTime() < minimumSaleAt
      ) {
        continue;
      }
      const identity = createHash("sha256")
        .update(marketplaceAccountId)
        .update("\0")
        .update(order.externalId)
        .digest("hex");
      await this.queue.add(
        "sale_push_send",
        { userId, marketplaceAccountId, externalOrderId: order.externalId },
        {
          jobId: `sale-push-${identity}`,
          attempts: 6,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.saleNotifications,
          },
          removeOnComplete: { age: 3 * 60 * 60, count: 50_000 },
          removeOnFail: { age: 30 * 24 * 60 * 60, count: 10_000 },
        },
      );
    }
  }
}

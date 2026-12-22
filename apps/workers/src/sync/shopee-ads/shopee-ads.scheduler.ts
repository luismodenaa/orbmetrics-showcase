import { Injectable, Logger } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import {
  IntegrationsService,
  MarketplaceAccountRepository,
  MarketplaceAdsConnectionRepository,
} from "@orbmetrics/core";
import { SHOPEE_ADS_WINDOWS } from "./shopee-ads.config";
import {
  resolveShopeeAdsRange,
  resolveShopeeAdsTodayKey,
} from "./shopee-ads-date.helpers";
import { ShopeeAdsQueueService } from "./shopee-ads-queue.service";
import { SHOPEE_ADS_QUEUES, SHOPEE_ADS_STAGES } from "./shopee-ads.types";
import type { SchedulerRunResult } from "../sync-job.types";
import { createHash } from "node:crypto";

const SHOPEE_ADS_BACKPRESSURE_LIMIT = 100;

@Injectable()
export class ShopeeAdsScheduler {
  private readonly logger = new Logger(ShopeeAdsScheduler.name);

  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly adsConnectionRepository: MarketplaceAdsConnectionRepository,
    private readonly integrationsService: IntegrationsService,
    private readonly queueService: ShopeeAdsQueueService,
  ) {}

  async scheduleReconcile(): Promise<SchedulerRunResult> {
    const range = resolveShopeeAdsRange(
      SHOPEE_ADS_WINDOWS.reconcileFromDaysBack,
      SHOPEE_ADS_WINDOWS.reconcileToDaysBack,
    );
    return this.scheduleClosedRange(
      SHOPEE_ADS_QUEUES.RECONCILE,
      range,
      "reconcile",
    );
  }

  async scheduleAudit(): Promise<SchedulerRunResult> {
    const range = resolveShopeeAdsRange(
      SHOPEE_ADS_WINDOWS.auditFromDaysBack,
      SHOPEE_ADS_WINDOWS.auditToDaysBack,
    );
    return this.scheduleClosedRange(
      SHOPEE_ADS_QUEUES.AUDIT,
      range,
      "audit",
    );
  }

  async scheduleLiveCostRefresh(): Promise<SchedulerRunResult> {
    const todayKey = resolveShopeeAdsTodayKey();
    return this.scheduleClosedRange(
      SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH,
      { dateFromKey: todayKey, dateToKey: todayKey },
      "live",
    );
  }

  private async scheduleClosedRange(
    queueName:
      | typeof SHOPEE_ADS_QUEUES.RECONCILE
      | typeof SHOPEE_ADS_QUEUES.AUDIT
      | typeof SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH,
    range: { dateFromKey: string; dateToKey: string },
    mode: "reconcile" | "audit" | "live",
  ): Promise<SchedulerRunResult> {
    if (process.env.SHOPEE_ADS_SYNC_ENABLED !== "true") {
      const message = `${queueName} skipped because SHOPEE_ADS_SYNC_ENABLED is disabled`;
      this.logger.warn(message);
      return { status: "skipped", jobsEnqueued: 0, message };
    }
    const pending = await this.queueService.pending(queueName);
    if (pending >= SHOPEE_ADS_BACKPRESSURE_LIMIT) {
      const message = `${queueName} skipped with ${pending} pending jobs`;
      this.logger.warn(message);
      return { status: "skipped", jobsEnqueued: 0, message };
    }

    const accounts = await this.accountRepository.findAllActiveAccounts();
    let jobsEnqueued = 0;
    for (const account of accounts) {
      if (
        account.marketplace !== Marketplace.SHOPEE ||
        !account.isActive ||
        account.actionRequiredReason ||
        account.billingSuspendedAt
      ) {
        continue;
      }

      const connection =
        await this.adsConnectionRepository.findActiveByMarketplaceAccountId(
          account.id,
        );
      if (!this.integrationsService.resolve(account.marketplace).ads) continue;

      const neverSynced = connection?.lastSyncAt === null;
      if (mode === "audit" && neverSynced) continue;

      const onboardingStage = this.resolveInitialStage(connection, "reconcile");
      if (mode === "reconcile" && neverSynced && onboardingStage) {
        const alreadyQueued = await this.queueService.pendingForAccount(
          SHOPEE_ADS_QUEUES.AUDIT,
          account.id,
        );
        if (!alreadyQueued) {
          await this.queueService.enqueueOnboardingAudit(
            account.id,
            onboardingStage,
          );
          jobsEnqueued += 1;
        }
        continue;
      }

      const stage = this.resolveInitialStage(connection, mode);
      if (!stage) continue;

      await this.queueService.enqueue(
        queueName,
        {
          marketplaceAccountId: account.id,
          ...range,
          stage,
        },
        this.jitterMs(account.id, mode),
      );
      jobsEnqueued += 1;
    }

    return {
      status: "completed",
      jobsEnqueued,
      metadata: { ...range, accountsEvaluated: accounts.length },
    };
  }

  private resolveInitialStage(
    connection: Awaited<
      ReturnType<
        MarketplaceAdsConnectionRepository["findActiveByMarketplaceAccountId"]
      >
    >,
    mode: "reconcile" | "audit" | "live",
  ):
    | typeof SHOPEE_ADS_STAGES.ACCOUNT
    | typeof SHOPEE_ADS_STAGES.CAMPAIGNS
    | typeof SHOPEE_ADS_STAGES.ITEMS
    | typeof SHOPEE_ADS_STAGES.LIVE_COST
    | null {
    if (
      !connection?.isActive ||
      connection.tokenStatus !== "healthy"
    ) {
      return null;
    }
    if (mode === "live") {
      return SHOPEE_ADS_STAGES.LIVE_COST;
    }
    return SHOPEE_ADS_STAGES.ACCOUNT;
  }

  private jitterMs(
    marketplaceAccountId: string,
    mode: "reconcile" | "audit" | "live",
  ): number {
    const digest = createHash("sha256")
      .update(`${mode}:${marketplaceAccountId}`)
      .digest();
    return digest.readUInt32BE(0) % 120_001;
  }
}

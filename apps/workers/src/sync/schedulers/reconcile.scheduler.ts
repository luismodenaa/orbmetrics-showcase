import { Injectable, Logger } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Marketplace } from "@prisma/client";
import { Queue } from "bullmq";
import { formatInTimeZone } from "date-fns-tz";
import {
  MarketplaceAccountRepository,
  OperationalEventsService,
  SYNC_QUEUES,
} from "@orbmetrics/core";
import {
  ORDER_RECONCILE_WINDOWS,
  ITEM_DIAGNOSTIC_VISIT_BUDGET,
  SYNC_BACKPRESSURE_LIMITS,
  SYNC_QUEUE_BACKOFF_MS,
  SYNC_QUEUE_JITTER_MS,
} from "../sync-timing.config";
import { SCHEDULER_JOB_NAMES, SchedulerRunResult } from "../sync-job.types";
import { ItemVisitsQueueService } from "../services/item-visits-queue.service";
import { resolveAdsClosedDayKey } from "../ads-date.helpers";
import { AdsRefreshQueueService } from "../services/ads-refresh-queue.service";

@Injectable()
export class ReconcileScheduler {
  private readonly logger = new Logger(ReconcileScheduler.name);

  constructor(
    private readonly marketplaceAccountRepository: MarketplaceAccountRepository,
    private readonly operationalEventsService: OperationalEventsService,
    private readonly itemVisitsQueueService: ItemVisitsQueueService,
    private readonly adsRefreshQueueService: AdsRefreshQueueService,
    @InjectQueue(SYNC_QUEUES.ORDERS_RECENT_RECONCILE)
    private readonly ordersRecentRefreshQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ORDERS_AUDIT_RECONCILE)
    private readonly ordersAuditRefreshQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ITEMS_RECONCILE)
    private readonly itemsRefreshQueue: Queue,
    @InjectQueue(SYNC_QUEUES.VISITS_RECONCILE)
    private readonly visitsReconcileQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ITEM_VISITS_REFRESH)
    private readonly itemVisitsRefreshQueue: Queue,
    @InjectQueue(SYNC_QUEUES.PROMOTIONS_RECONCILE)
    private readonly promotionsRefreshQueue: Queue,
    @InjectQueue(SYNC_QUEUES.POST_PURCHASE_RECONCILE)
    private readonly postPurchaseReconcileQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADS_AUDIT)
    private readonly adsAuditQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADS_LIVE_COST_REFRESH)
    private readonly adsLiveCostRefreshQueue: Queue,
  ) {}

  async scheduleOrdersRecentRefresh(): Promise<SchedulerRunResult> {
    return this.scheduleOrdersRefreshForMode({
      schedulerName: SCHEDULER_JOB_NAMES.ORDERS_RECENT_RECONCILE,
      queue: this.ordersRecentRefreshQueue,
      queueName: SYNC_QUEUES.ORDERS_RECENT_RECONCILE,
      mode: "recent",
      daysBack: ORDER_RECONCILE_WINDOWS.recentDaysBack,
      dateFilter: "date_last_updated",
      jitterMs: SYNC_QUEUE_JITTER_MS.ordersRefresh,
    });
  }

  async scheduleOrdersAuditRefresh(): Promise<SchedulerRunResult> {
    return this.scheduleOrdersRefreshForMode({
      schedulerName: SCHEDULER_JOB_NAMES.ORDERS_AUDIT_RECONCILE,
      queue: this.ordersAuditRefreshQueue,
      queueName: SYNC_QUEUES.ORDERS_AUDIT_RECONCILE,
      mode: "audit",
      daysBack: ORDER_RECONCILE_WINDOWS.auditDaysBack,
      dateFilter: "date_last_updated",
      jitterMs: SYNC_QUEUE_JITTER_MS.ordersRefresh,
    });
  }

  private async scheduleOrdersRefreshForMode(params: {
    schedulerName:
      | typeof SCHEDULER_JOB_NAMES.ORDERS_RECENT_RECONCILE
      | typeof SCHEDULER_JOB_NAMES.ORDERS_AUDIT_RECONCILE;
    queue: Queue;
    queueName:
      | typeof SYNC_QUEUES.ORDERS_RECENT_RECONCILE
      | typeof SYNC_QUEUES.ORDERS_AUDIT_RECONCILE;
    mode: "recent" | "audit";
    daysBack: number;
    dateFilter: "date_closed" | "date_last_updated";
    jitterMs: number;
  }): Promise<SchedulerRunResult> {
    const runKey = this.currentUtcHourKey();
    const counts = await params.queue.getJobCounts("active", "waiting", "delayed");
    const total = counts.active + counts.waiting + counts.delayed;
    if (total > SYNC_BACKPRESSURE_LIMITS.ordersRefresh) {
      const message = `[backpressure] fila ${params.queueName} com ${total} jobs pendentes — skip`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: params.schedulerName,
        queueName: params.queueName,
        pendingJobs: total,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.ordersRefresh,
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          pendingJobs: total,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.ordersRefresh,
        },
      };
    }

    this.logger.log(
      `[reconcile-scheduler] enfileirando orders.${params.mode} para todas as contas ativas`,
    );
    const accounts = await this.getActiveAccounts();

    for (const account of accounts) {
      await params.queue.add(
        params.queueName,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          daysBack: params.daysBack,
          mode: params.mode,
          dateFilter: params.dateFilter,
        },
        {
          jobId: `orders-${params.mode}-${runKey}-${account.id}`,
          attempts: 2,
          backoff: { type: "exponential", delay: 5000 },
          removeOnComplete: 50,
          removeOnFail: 20,
          delay: Math.random() * params.jitterMs,
        },
      );
    }

    this.logger.log(
      `${accounts.length} jobs de ${params.queueName} enfileirados`,
    );

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: params.schedulerName,
      queueName: params.queueName,
      jobsEnqueued: accounts.length,
      accountsEvaluated: accounts.length,
      metadata: {
        pendingJobsBefore: total,
        mode: params.mode,
        daysBack: params.daysBack,
        dateFilter: params.dateFilter,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: accounts.length,
      metadata: {
        accountsEvaluated: accounts.length,
        pendingJobsBefore: total,
        mode: params.mode,
        daysBack: params.daysBack,
        dateFilter: params.dateFilter,
      },
    };
  }

  async scheduleItemsRefresh(): Promise<SchedulerRunResult> {
    const runKey = this.currentUtcHourKey();
    const counts = await this.itemsRefreshQueue.getJobCounts("active", "waiting", "delayed");
    const total = counts.active + counts.waiting + counts.delayed;
    if (total > SYNC_BACKPRESSURE_LIMITS.itemsRefresh) {
      const message = `[backpressure] fila ${SYNC_QUEUES.ITEMS_RECONCILE} com ${total} jobs pendentes — skip`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.ITEMS_RECONCILE,
        queueName: SYNC_QUEUES.ITEMS_RECONCILE,
        pendingJobs: total,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.itemsRefresh,
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          pendingJobs: total,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.itemsRefresh,
        },
      };
    }

    this.logger.log(
      "[reconcile-scheduler] enfileirando refresh de anúncios para todas as contas ativas",
    );
    const accounts = await this.getActiveAccounts();

    for (const account of accounts) {
      await this.itemsRefreshQueue.add(
        SYNC_QUEUES.ITEMS_RECONCILE,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
        },
        {
          jobId: `items-refresh-${runKey}-${account.id}`,
          attempts: 2,
          backoff: { type: "exponential", delay: 10_000 },
          removeOnComplete: 50,
          removeOnFail: 20,
          delay: Math.random() * SYNC_QUEUE_JITTER_MS.itemsRefresh,
        },
      );
    }

    this.logger.log(
      `${accounts.length} jobs de ${SYNC_QUEUES.ITEMS_RECONCILE} enfileirados`,
    );

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.ITEMS_RECONCILE,
      queueName: SYNC_QUEUES.ITEMS_RECONCILE,
      jobsEnqueued: accounts.length,
      accountsEvaluated: accounts.length,
      metadata: {
        pendingJobsBefore: total,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: accounts.length,
      metadata: {
        accountsEvaluated: accounts.length,
        pendingJobsBefore: total,
      },
    };
  }

  async scheduleVisitsReconcile(): Promise<SchedulerRunResult> {
    const runKey = this.currentUtcHourKey();
    const total = await this.getQueueLoad(this.visitsReconcileQueue);
    if (total > SYNC_BACKPRESSURE_LIMITS.itemVisitsRefresh) {
      const message = `[backpressure] fila ${SYNC_QUEUES.VISITS_RECONCILE} com ${total} jobs pendentes — skip`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.VISITS_RECONCILE,
        queueName: SYNC_QUEUES.VISITS_RECONCILE,
        pendingJobs: total,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.itemVisitsRefresh,
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          pendingJobs: total,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.itemVisitsRefresh,
        },
      };
    }

    this.logger.log(
      "[reconcile-scheduler] enfileirando reconcile agregado de visitas por conta para todas as contas ativas",
    );
    const accounts = await this.getActiveAccounts(Marketplace.MERCADO_LIVRE);

    for (const account of accounts) {
      await this.itemVisitsQueueService.enqueueAccountClosedDayRoot({
        account,
        runKey,
        delayMs: Math.random() * SYNC_QUEUE_JITTER_MS.itemVisitsRefresh,
      });
    }

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.VISITS_RECONCILE,
      queueName: SYNC_QUEUES.VISITS_RECONCILE,
      jobsEnqueued: accounts.length,
      accountsEvaluated: accounts.length,
      metadata: {
        pendingJobsBefore: total,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: accounts.length,
      metadata: {
        accountsEvaluated: accounts.length,
        pendingJobsBefore: total,
      },
    };
  }

  async scheduleItemVisitsRefresh(): Promise<SchedulerRunResult> {
    const runKey = this.currentUtcHourKey();
    const dayKey = formatInTimeZone(new Date(), "America/Sao_Paulo", "yyyy-MM-dd");
    const total = await this.getQueueLoad(this.itemVisitsRefreshQueue);
    if (total > SYNC_BACKPRESSURE_LIMITS.itemVisitsRefresh) {
      const message = `[backpressure] fila ${SYNC_QUEUES.ITEM_VISITS_REFRESH} com ${total} jobs pendentes — skip`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.ITEM_VISITS_REFRESH,
        queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH,
        pendingJobs: total,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.itemVisitsRefresh,
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          pendingJobs: total,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.itemVisitsRefresh,
        },
      };
    }

    this.logger.log(
      "[reconcile-scheduler] enfileirando coleta rotativa de visitas por anúncio",
    );
    const accounts = await this.getActiveAccounts(Marketplace.MERCADO_LIVRE);

    const ordered = [...accounts].sort((a, b) => a.id.localeCompare(b.id));
    const start = ordered.length > 0
      ? Math.floor(Date.parse(`${dayKey}T00:00:00.000Z`) / 86_400_000) % ordered.length
      : 0;
    const rotated = [...ordered.slice(start), ...ordered.slice(0, start)];
    let remaining = ITEM_DIAGNOSTIC_VISIT_BUDGET.appDaily;
    let jobsEnqueued = 0;
    for (const [index, account] of rotated.entries()) {
      if (remaining <= 0) break;
      const fairShare = Math.max(1, Math.floor(remaining / (rotated.length - index)));
      const dailyLimit = Math.min(ITEM_DIAGNOSTIC_VISIT_BUDGET.accountDaily, fairShare);
      await this.itemVisitsQueueService.enqueueDiagnosticScan({
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        mode: "closed_day",
        runKey,
        dayKey,
        remainingBudget: dailyLimit,
        dailyLimit,
        delayMs: Math.random() * SYNC_QUEUE_JITTER_MS.itemVisitsRefresh,
      });
      jobsEnqueued++;
      remaining -= dailyLimit;
    }

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.ITEM_VISITS_REFRESH,
      queueName: SYNC_QUEUES.ITEM_VISITS_REFRESH,
      jobsEnqueued,
      accountsEvaluated: accounts.length,
      metadata: {
        pendingJobsBefore: total,
        mode: "closed_day",
        requestBudget: ITEM_DIAGNOSTIC_VISIT_BUDGET.appDaily,
      },
    });

    return {
      status: "completed",
      jobsEnqueued,
      metadata: {
        accountsEvaluated: accounts.length,
        pendingJobsBefore: total,
        mode: "closed_day",
        requestBudget: ITEM_DIAGNOSTIC_VISIT_BUDGET.appDaily,
      },
    };
  }

  async schedulePromotionsRefresh(): Promise<SchedulerRunResult> {
    const runKey = this.currentUtcHourKey();
    const counts = await this.promotionsRefreshQueue.getJobCounts("active", "waiting", "delayed");
    const total = counts.active + counts.waiting + counts.delayed;
    if (total > SYNC_BACKPRESSURE_LIMITS.promotionsRefresh) {
      const message = `[backpressure] fila ${SYNC_QUEUES.PROMOTIONS_RECONCILE} com ${total} jobs pendentes — skip`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.PROMOTIONS_RECONCILE,
        queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
        pendingJobs: total,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.promotionsRefresh,
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          pendingJobs: total,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.promotionsRefresh,
        },
      };
    }

    this.logger.log(
      "[reconcile-scheduler] enfileirando refresh de promoções para todas as contas ativas",
    );
    const accounts = await this.getActiveAccounts(Marketplace.MERCADO_LIVRE);

    for (const account of accounts) {
      await this.promotionsRefreshQueue.add(
        SYNC_QUEUES.PROMOTIONS_RECONCILE,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
        },
        {
          jobId: `promotions-refresh-${runKey}-${account.id}`,
          attempts: 2,
          backoff: { type: "exponential", delay: 10_000 },
          removeOnComplete: 50,
          removeOnFail: 20,
          delay: Math.random() * SYNC_QUEUE_JITTER_MS.promotionsRefresh,
        },
      );
    }

    this.logger.log(
      `${accounts.length} jobs de ${SYNC_QUEUES.PROMOTIONS_RECONCILE} enfileirados`,
    );

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.PROMOTIONS_RECONCILE,
      queueName: SYNC_QUEUES.PROMOTIONS_RECONCILE,
      jobsEnqueued: accounts.length,
      accountsEvaluated: accounts.length,
      metadata: {
        pendingJobsBefore: total,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: accounts.length,
      metadata: {
        accountsEvaluated: accounts.length,
        pendingJobsBefore: total,
      },
    };
  }

  async schedulePostPurchaseReconcile(): Promise<SchedulerRunResult> {
    const runKey = this.currentUtcHourKey();
    const total = await this.getQueueLoad(this.postPurchaseReconcileQueue);
    if (total > SYNC_BACKPRESSURE_LIMITS.postPurchaseReconcile) {
      const message = `[backpressure] fila ${SYNC_QUEUES.POST_PURCHASE_RECONCILE} com ${total} jobs pendentes — skip`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.POST_PURCHASE_RECONCILE,
        queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
        pendingJobs: total,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.postPurchaseReconcile,
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          pendingJobs: total,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.postPurchaseReconcile,
        },
      };
    }

    this.logger.log(
      "[reconcile-scheduler] enfileirando reconcile de pós-venda para todas as contas ativas",
    );
    const accounts = await this.getActiveAccounts(Marketplace.MERCADO_LIVRE);

    for (const account of accounts) {
      await this.postPurchaseReconcileQueue.add(
        SYNC_QUEUES.POST_PURCHASE_RECONCILE,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          daysBack: 2,
        },
        {
          jobId: `post-purchase-reconcile-${runKey}-${account.id}`,
          attempts: 2,
          backoff: {
            type: "exponential",
            delay: SYNC_QUEUE_BACKOFF_MS.postPurchaseReconcile,
          },
          removeOnComplete: 50,
          removeOnFail: 20,
          delay: Math.random() * SYNC_QUEUE_JITTER_MS.postPurchaseReconcile,
        },
      );
    }

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.POST_PURCHASE_RECONCILE,
      queueName: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
      jobsEnqueued: accounts.length,
      accountsEvaluated: accounts.length,
      metadata: {
        pendingJobsBefore: total,
        daysBack: 2,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: accounts.length,
      metadata: {
        accountsEvaluated: accounts.length,
        pendingJobsBefore: total,
        daysBack: 2,
      },
    };
  }

  async scheduleAdsRefresh(): Promise<SchedulerRunResult> {
    return this.enqueueAdsRefresh(this.currentUtcHourKey());
  }

  async scheduleAdsAudit(): Promise<SchedulerRunResult> {
    const targetDateKey = resolveAdsClosedDayKey(2);
    return this.enqueueAdsAudit(this.currentUtcHourKey(), targetDateKey);
  }

  async scheduleAdsLiveCostRefresh(): Promise<SchedulerRunResult> {
    const pending = await this.getQueueLoad(this.adsLiveCostRefreshQueue);
    if (pending > SYNC_BACKPRESSURE_LIMITS.adsLiveCostRefresh) {
      const message = `[backpressure] fila ${SYNC_QUEUES.ADS_LIVE_COST_REFRESH} com ${pending} jobs pendentes — skip`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.ADS_LIVE_COST_REFRESH,
        queueName: SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
        pendingJobs: pending,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.adsLiveCostRefresh,
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          pendingJobs: pending,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.adsLiveCostRefresh,
        },
      };
    }

    const accounts =
      await this.marketplaceAccountRepository.findAdsSyncEligibleAccounts(true);

    const slot = new Date().toISOString().slice(0, 13);

    for (const account of accounts) {
      await this.adsLiveCostRefreshQueue.add(
        SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
        { marketplaceAccountId: account.id, marketplace: account.marketplace },
        {
          jobId: `ads-live-cost-refresh-${slot}-${account.id}`,
          attempts: 2,
          backoff: { type: "exponential", delay: 10_000 },
          removeOnComplete: 30,
          removeOnFail: 20,
          delay: Math.random() * SYNC_QUEUE_JITTER_MS.adsLiveCostRefresh,
        },
      );
    }

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.ADS_LIVE_COST_REFRESH,
      queueName: SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
      jobsEnqueued: accounts.length,
      accountsEvaluated: accounts.length,
      metadata: {
        pendingJobsBefore: pending,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: accounts.length,
      metadata: {
        accountsEvaluated: accounts.length,
        pendingJobsBefore: pending,
      },
    };
  }

  private async enqueueAdsRefresh(slot: string): Promise<SchedulerRunResult> {
    const pressure = await this.adsRefreshQueueService.getPressure();
    const adsRefreshTotal = pressure.refresh;
    const adsBackfillTotal = pressure.backfill;
    const adsAuditTotal = pressure.audit;
    if (adsRefreshTotal > SYNC_BACKPRESSURE_LIMITS.adsRefresh) {
      const message = `[backpressure] fila ${SYNC_QUEUES.ADS_RECONCILE} com ${adsRefreshTotal} jobs pendentes — skip (${slot})`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.ADS_REFRESH,
        queueName: SYNC_QUEUES.ADS_RECONCILE,
        pendingJobs: adsRefreshTotal,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.adsRefresh,
        slot,
        metadata: {
          adsRefreshPending: adsRefreshTotal,
        },
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          slot,
          adsRefreshPending: adsRefreshTotal,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.adsRefresh,
        },
      };
    }
    if (
      adsRefreshTotal + adsBackfillTotal + adsAuditTotal >
      SYNC_BACKPRESSURE_LIMITS.adsCombined
    ) {
      const message = `[backpressure] pressão de Ads elevada refresh=${adsRefreshTotal} audit=${adsAuditTotal} backfill=${adsBackfillTotal} — skip ${SYNC_QUEUES.ADS_RECONCILE} (${slot})`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.ADS_REFRESH,
        queueName: SYNC_QUEUES.ADS_RECONCILE,
        pendingJobs: adsRefreshTotal + adsBackfillTotal + adsAuditTotal,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.adsCombined,
        slot,
        metadata: {
          adsRefreshPending: adsRefreshTotal,
          adsAuditPending: adsAuditTotal,
          adsBackfillPending: adsBackfillTotal,
          combinedLimit: SYNC_BACKPRESSURE_LIMITS.adsCombined,
        },
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          slot,
          adsRefreshPending: adsRefreshTotal,
          adsAuditPending: adsAuditTotal,
          adsBackfillPending: adsBackfillTotal,
          combinedLimit: SYNC_BACKPRESSURE_LIMITS.adsCombined,
        },
      };
    }

    this.logger.log(`[reconcile-scheduler] enfileirando ads-refresh (${slot})`);
    const accounts =
      await this.marketplaceAccountRepository.findAdsSyncEligibleAccounts();

    for (const account of accounts) {
      await this.adsRefreshQueueService.enqueueClosedDayRefresh(account, {
        delayMs: Math.random() * SYNC_QUEUE_JITTER_MS.adsRefresh,
      });
    }

    this.logger.log(`${accounts.length} jobs de ${SYNC_QUEUES.ADS_RECONCILE} enfileirados (${slot})`);

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.ADS_REFRESH,
      queueName: SYNC_QUEUES.ADS_RECONCILE,
      jobsEnqueued: accounts.length,
      accountsEvaluated: accounts.length,
      slot,
      metadata: {
        adsRefreshPendingBefore: adsRefreshTotal,
        adsAuditPendingBefore: adsAuditTotal,
        adsBackfillPendingBefore: adsBackfillTotal,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: accounts.length,
      metadata: {
        slot,
        accountsEvaluated: accounts.length,
        adsRefreshPendingBefore: adsRefreshTotal,
        adsAuditPendingBefore: adsAuditTotal,
        adsBackfillPendingBefore: adsBackfillTotal,
      },
    };
  }

  private async enqueueAdsAudit(
    slot: string,
    targetDateKey: string,
  ): Promise<SchedulerRunResult> {
    const pressure = await this.adsRefreshQueueService.getPressure();
    const adsAuditTotal = pressure.audit;
    const adsRefreshTotal = pressure.refresh;
    const adsBackfillTotal = pressure.backfill;
    if (adsAuditTotal > SYNC_BACKPRESSURE_LIMITS.adsAudit) {
      const message = `[backpressure] fila ${SYNC_QUEUES.ADS_AUDIT} com ${adsAuditTotal} jobs pendentes — skip (${slot})`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.ADS_AUDIT,
        queueName: SYNC_QUEUES.ADS_AUDIT,
        pendingJobs: adsAuditTotal,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.adsAudit,
        slot,
        metadata: {
          targetDateKey,
          adsAuditPending: adsAuditTotal,
        },
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          slot,
          targetDateKey,
          adsAuditPending: adsAuditTotal,
          backpressureLimit: SYNC_BACKPRESSURE_LIMITS.adsAudit,
        },
      };
    }
    if (
      adsAuditTotal + adsRefreshTotal + adsBackfillTotal >
      SYNC_BACKPRESSURE_LIMITS.adsCombined
    ) {
      const message = `[backpressure] pressão de Ads elevada refresh=${adsRefreshTotal} audit=${adsAuditTotal} backfill=${adsBackfillTotal} — skip ${SYNC_QUEUES.ADS_AUDIT} (${slot})`;
      this.logger.warn(message);
      await this.operationalEventsService.reconcileBackpressureSkipped({
        schedulerName: SCHEDULER_JOB_NAMES.ADS_AUDIT,
        queueName: SYNC_QUEUES.ADS_AUDIT,
        pendingJobs: adsAuditTotal + adsRefreshTotal + adsBackfillTotal,
        backpressureLimit: SYNC_BACKPRESSURE_LIMITS.adsCombined,
        slot,
        metadata: {
          targetDateKey,
          adsRefreshPending: adsRefreshTotal,
          adsAuditPending: adsAuditTotal,
          adsBackfillPending: adsBackfillTotal,
          combinedLimit: SYNC_BACKPRESSURE_LIMITS.adsCombined,
        },
      });
      return {
        status: "skipped",
        jobsEnqueued: 0,
        message,
        metadata: {
          slot,
          targetDateKey,
          adsRefreshPending: adsRefreshTotal,
          adsAuditPending: adsAuditTotal,
          adsBackfillPending: adsBackfillTotal,
          combinedLimit: SYNC_BACKPRESSURE_LIMITS.adsCombined,
        },
      };
    }

    this.logger.log(
      `[reconcile-scheduler] enfileirando ads-audit (${slot}) targetDate=${targetDateKey}`,
    );
    const accounts =
      await this.marketplaceAccountRepository.findAdsSyncEligibleAccounts();

    for (const account of accounts) {
      await this.adsAuditQueue.add(
        SYNC_QUEUES.ADS_AUDIT,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          targetDateKey,
          stage: "checksum",
        },
        {
          jobId: `ads-audit-${targetDateKey}-${account.id}`,
          attempts: 1,
          removeOnComplete: true,
          removeOnFail: false,
          delay: Math.random() * SYNC_QUEUE_JITTER_MS.adsAudit,
        },
      );
    }

    this.logger.log(
      `${accounts.length} jobs de ${SYNC_QUEUES.ADS_AUDIT} enfileirados (${slot}) targetDate=${targetDateKey}`,
    );

    await this.operationalEventsService.reconcileRunSummary({
      schedulerName: SCHEDULER_JOB_NAMES.ADS_AUDIT,
      queueName: SYNC_QUEUES.ADS_AUDIT,
      jobsEnqueued: accounts.length,
      accountsEvaluated: accounts.length,
      slot,
      metadata: {
        targetDateKey,
        adsRefreshPendingBefore: adsRefreshTotal,
        adsAuditPendingBefore: adsAuditTotal,
        adsBackfillPendingBefore: adsBackfillTotal,
      },
    });

    return {
      status: "completed",
      jobsEnqueued: accounts.length,
      metadata: {
        slot,
        targetDateKey,
        accountsEvaluated: accounts.length,
        adsRefreshPendingBefore: adsRefreshTotal,
        adsAuditPendingBefore: adsAuditTotal,
        adsBackfillPendingBefore: adsBackfillTotal,
      },
    };
  }

  private async getActiveAccounts(marketplace?: Marketplace) {
    return this.marketplaceAccountRepository.findSyncEligibleAccounts(marketplace);
  }

  private async getQueueLoad(queue: Queue): Promise<number> {
    const counts = await queue.getJobCounts("active", "waiting", "delayed");
    return counts.active + counts.waiting + counts.delayed;
  }

  private currentUtcHourKey(): string {
    return new Date().toISOString().slice(0, 13);
  }
}

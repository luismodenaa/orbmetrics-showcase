import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import {
  OperationalEventsService,
  SchedulerExecutionRunnerService,
  SYNC_QUEUES,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import { BaseSyncProcessor } from "./base-sync.processor";
import {
  SchedulerJobData,
  SCHEDULER_JOB_NAMES,
  SchedulerRunResult,
} from "../sync-job.types";
import { ReconcileScheduler } from "../schedulers/reconcile.scheduler";
import { MaintenanceScheduler } from "../schedulers/maintenance.scheduler";
import { SalesDigestDispatcherService } from "../schedulers/sales-digest-dispatcher.service";
import { OnboardingRecoveryScheduler } from "../schedulers/onboarding-recovery.scheduler";
import { WebPushRecoveryScheduler } from "../schedulers/web-push-recovery.scheduler";
import { ShopeeAdsScheduler } from "../shopee-ads/shopee-ads.scheduler";

@Processor(SYNC_QUEUES.SCHEDULER, { concurrency: 1 })
export class SchedulerProcessor extends BaseSyncProcessor<SchedulerJobData> {
  constructor(
    private readonly reconcileScheduler: ReconcileScheduler,
    private readonly maintenanceScheduler: MaintenanceScheduler,
    private readonly salesDigestDispatcher: SalesDigestDispatcherService,
    private readonly onboardingRecoveryScheduler: OnboardingRecoveryScheduler,
    private readonly webPushRecoveryScheduler: WebPushRecoveryScheduler,
    private readonly shopeeAdsScheduler: ShopeeAdsScheduler,
    private readonly schedulerExecutionRunner: SchedulerExecutionRunnerService,
    private readonly operationalEventsService: OperationalEventsService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(SchedulerProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<SchedulerJobData>): Promise<void> {
    const schedulerName = job.data.schedulerName;

    try {
      await this.schedulerExecutionRunner.run(
        {
          schedulerName,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          metadata: { repeatJobKey: job.repeatJobKey ?? null },
        },
        () => this.dispatchScheduler(schedulerName, job.data.force),
      );
    } catch (error) {
      await this.operationalEventsService.criticalSchedulerFailure({
        schedulerName,
        jobId: String(job.id),
        message: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  private dispatchScheduler(
    schedulerName: SchedulerJobData["schedulerName"],
    force?: boolean,
  ): Promise<SchedulerRunResult> {
    switch (schedulerName) {
      case SCHEDULER_JOB_NAMES.ONBOARDING_RECOVERY:
        return this.onboardingRecoveryScheduler.scheduleRecovery();
      case SCHEDULER_JOB_NAMES.ORDERS_RECENT_RECONCILE:
        return this.reconcileScheduler.scheduleOrdersRecentRefresh();
      case SCHEDULER_JOB_NAMES.ORDERS_AUDIT_RECONCILE:
        return this.reconcileScheduler.scheduleOrdersAuditRefresh();
      case SCHEDULER_JOB_NAMES.ITEMS_RECONCILE:
        return this.reconcileScheduler.scheduleItemsRefresh();
      case SCHEDULER_JOB_NAMES.VISITS_RECONCILE:
        return this.reconcileScheduler.scheduleVisitsReconcile();
      case SCHEDULER_JOB_NAMES.ITEM_VISITS_REFRESH:
        return this.reconcileScheduler.scheduleItemVisitsRefresh();
      case SCHEDULER_JOB_NAMES.PROMOTIONS_RECONCILE:
        return this.reconcileScheduler.schedulePromotionsRefresh();
      case SCHEDULER_JOB_NAMES.POST_PURCHASE_RECONCILE:
        return this.reconcileScheduler.schedulePostPurchaseReconcile();
      case SCHEDULER_JOB_NAMES.ADS_REFRESH:
        return this.reconcileScheduler.scheduleAdsRefresh();
      case SCHEDULER_JOB_NAMES.ADS_AUDIT:
        return this.reconcileScheduler.scheduleAdsAudit();
      case SCHEDULER_JOB_NAMES.ADS_LIVE_COST_REFRESH:
        return this.reconcileScheduler.scheduleAdsLiveCostRefresh();
      case SCHEDULER_JOB_NAMES.SHOPEE_ADS_RECONCILE:
        return this.shopeeAdsScheduler.scheduleReconcile();
      case SCHEDULER_JOB_NAMES.SHOPEE_ADS_AUDIT:
        return this.shopeeAdsScheduler.scheduleAudit();
      case SCHEDULER_JOB_NAMES.SHOPEE_ADS_LIVE_COST_REFRESH:
        return this.shopeeAdsScheduler.scheduleLiveCostRefresh();
      case SCHEDULER_JOB_NAMES.TOKEN_REFRESH:
        return this.maintenanceScheduler.scheduleTokenRefresh();
      case SCHEDULER_JOB_NAMES.AUDIT_LOGS_CLEANUP:
        return this.maintenanceScheduler.cleanupAuditLogs();
      case SCHEDULER_JOB_NAMES.OBSERVABILITY_RETENTION_BACKFILL:
        return this.maintenanceScheduler.backfillObservabilityRetention();
      case SCHEDULER_JOB_NAMES.SNAPSHOT_COMPACTION:
        return this.maintenanceScheduler.runAnalyticsCompaction();
      case SCHEDULER_JOB_NAMES.REPUTATION_REFRESH:
        return this.maintenanceScheduler.refreshReputation();
      case SCHEDULER_JOB_NAMES.REVENUE_AWARDS_REFRESH:
        return this.maintenanceScheduler.refreshRevenueAwards();
      case SCHEDULER_JOB_NAMES.SALES_DIGEST_DISPATCH:
        return this.salesDigestDispatcher.scheduleSalesDigestDispatch({ force });
      case SCHEDULER_JOB_NAMES.WEB_PUSH_RECOVERY:
        return this.webPushRecoveryScheduler.scheduleRecovery();
      default:
        throw new Error(`Unknown scheduler ${schedulerName}`);
    }
  }
}

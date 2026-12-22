import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Job, JobSchedulerJson, Queue } from "bullmq";
import { Marketplace, SystemRole } from "@prisma/client";
import {
  CacheService,
  AdminBroadcastService,
  MarketplaceAccountRepository,
  MarketplaceAdsConnectionRepository,
  MarketplaceAccountService,
  MarketplaceOnboardingStateService,
  OperationalSyncFailureService,
  AuditEventService,
  OPERATIONAL_SCHEDULER_DEFINITIONS,
  PresenceService,
  PrismaService,
  SCHEDULER_DEFINITIONS,
  SALES_DIGEST_DISPATCH_SCHEDULER_NAME,
  SchedulerExecutionService,
  SyncEventService,
  WorkerHeartbeatService,
  WorkerJobExecutionService,
  SYNC_QUEUES,
  ORDER_CANCELLED_STATUSES,
} from "@orbmetrics/core";
import type { SchedulerDefinition } from "@orbmetrics/core";
import { UsersService } from "../users/users.service";
import { AdminStatsDto } from "./dto/admin-stats.dto";
import {
  AdminFailedJobsDto,
  AdminQueuesDto,
  FailedJobDto,
} from "./dto/admin-queue-status.dto";
import {
  AdminSchedulerExecutionDto,
  SchedulerConfigDto,
  AdminSchedulersDto,
  AdminSchedulerStatusRowDto,
} from "./dto/admin-scheduler-status.dto";
import {
  AdminSyncEventsDto,
  AdminSyncEventRowDto,
} from "./dto/admin-sync-events.dto";
import {
  AdminOperationalSyncFailuresDto,
  AdminOperationalSyncFailureRowDto,
} from "./dto/admin-operational-sync-failures.dto";
import { AdminUserListDto } from "./dto/admin-user-list.dto";
import {
  AdminEmailPreviewDto,
  AdminEmailSendDto,
} from "./dto/admin-email-broadcast.dto";
import {
  AdminPresenceDto,
  AdminPresenceUserDto,
} from "./dto/admin-presence.dto";
import {
  UpdateQueueConfigDto,
  QueueConfigDto,
  UpdateSchedulerConfigDto,
  VisitsBackfillDto,
  ShopeeAdsBackfillDto,
} from "./dto/admin-queue-config.dto";
import { formatInTimeZone } from "date-fns-tz";
import {
  countVisibleFailedJobs,
  isHandledMarketplaceActionFailure,
} from "./admin-queue-failure-filter";
import {
  AdminAuditEventsDto,
  AdminAuditEventsQueryDto,
  AdminWorkerJobExecutionsDto,
  AdminWorkerJobExecutionsQueryDto,
} from "./dto/admin-observability.dto";
import {
  computeSchedulerHealthStatus,
  schedulerHealthGraceSeconds,
} from "./admin-scheduler-health";
import { mayRemoveAdminQueueJobs } from "./admin-audit-queue-policy";

type SyncQueueName = (typeof SYNC_QUEUES)[keyof typeof SYNC_QUEUES];
const CLEAR_QUEUE_JOB_TYPES = [
  "waiting",
  "delayed",
  "prioritized",
  "paused",
] as const;
const CLEAR_QUEUE_BATCH_SIZE = 500;
const VISITS_BACKFILL_JITTER_MS = 120_000;
const SHOPEE_ADS_BACKFILL_CHUNK_DAYS = 30;
const SHOPEE_ADS_BACKFILL_MAX_MONTHS = 6;
const ACCOUNT_ACTION_FAILURE_QUEUE_NAMES = new Set<string>([
  SYNC_QUEUES.WEBHOOK_INGEST,
  SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
  SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST,
  SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
  SYNC_QUEUES.ORDERS_RECENT_RECONCILE,
  SYNC_QUEUES.ORDERS_AUDIT_RECONCILE,
  SYNC_QUEUES.ITEMS_RECONCILE,
  SYNC_QUEUES.VISITS_RECONCILE,
  SYNC_QUEUES.ITEM_VISITS_REFRESH,
  SYNC_QUEUES.PROMOTIONS_RECONCILE,
  SYNC_QUEUES.POST_PURCHASE_RECONCILE,
  SYNC_QUEUES.SHIPMENTS_RECONCILE,
  SYNC_QUEUES.PROMOTION_MUTATIONS,
  SYNC_QUEUES.ONBOARDING_CORE,
  SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
  SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
  SYNC_QUEUES.ADS_RECONCILE,
  SYNC_QUEUES.ADS_AUDIT,
  SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
  SYNC_QUEUES.SHOPEE_ADS_RECONCILE,
  SYNC_QUEUES.SHOPEE_ADS_AUDIT,
  SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH,
  SYNC_QUEUES.SHOPEE_ADS_BACKFILL,
]);
const WEBHOOK_QUEUE_NAMES = new Set<string>([
  SYNC_QUEUES.WEBHOOK_INGEST,
  SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
  SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST,
  SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
]);
const ACCOUNT_ACTION_LEGACY_SCAN_LIMIT = 500;
const QUEUE_DEFAULT_CONCURRENCY: Record<SyncQueueName, number> = {
  [SYNC_QUEUES.SCHEDULER]: 1,
  [SYNC_QUEUES.WEBHOOK_INGEST]: 10,
  [SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST]: 1,
  [SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST]: 1,
  [SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST]: 1,
  [SYNC_QUEUES.ORDERS_RECENT_RECONCILE]: 3,
  [SYNC_QUEUES.ORDERS_AUDIT_RECONCILE]: 2,
  [SYNC_QUEUES.ITEMS_RECONCILE]: 3,
  [SYNC_QUEUES.VISITS_RECONCILE]: 1,
  [SYNC_QUEUES.ITEM_VISITS_REFRESH]: 1,
  [SYNC_QUEUES.PROMOTIONS_RECONCILE]: 2,
  [SYNC_QUEUES.POST_PURCHASE_RECONCILE]: 1,
  [SYNC_QUEUES.SHIPMENTS_RECONCILE]: 2,
  [SYNC_QUEUES.PROMOTION_MUTATIONS]: 1,
  [SYNC_QUEUES.ONBOARDING_CORE]: 1,
  [SYNC_QUEUES.ONBOARDING_HISTORY_ADS]: 1,
  [SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS]: 1,
  [SYNC_QUEUES.ADS_RECONCILE]: 1,
  [SYNC_QUEUES.ADS_AUDIT]: 1,
  [SYNC_QUEUES.ADS_LIVE_COST_REFRESH]: 1,
  [SYNC_QUEUES.SHOPEE_ADS_RECONCILE]: 1,
  [SYNC_QUEUES.SHOPEE_ADS_AUDIT]: 1,
  [SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH]: 1,
  [SYNC_QUEUES.SHOPEE_ADS_BACKFILL]: 1,
  [SYNC_QUEUES.POSITIONING_ANALYSIS]: 1,
  [SYNC_QUEUES.SALES_DIGEST]: 4,
  [SYNC_QUEUES.SALE_NOTIFICATIONS]: 8,
  [SYNC_QUEUES.ADMIN_BROADCAST]: 5,
  [SYNC_QUEUES.WEB_PUSH_DISPATCH]: 5,
  [SYNC_QUEUES.ADMIN_AUDIT]: 2,
};

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cacheService: CacheService,
    private readonly marketplaceAccountRepository: MarketplaceAccountRepository,
    private readonly marketplaceAdsConnectionRepository: MarketplaceAdsConnectionRepository,
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly onboardingStateService: MarketplaceOnboardingStateService,
    private readonly schedulerExecutionService: SchedulerExecutionService,
    private readonly syncEventService: SyncEventService,
    private readonly auditEventService: AuditEventService,
    private readonly workerJobExecutionService: WorkerJobExecutionService,
    private readonly workerHeartbeatService: WorkerHeartbeatService,
    private readonly operationalSyncFailureService: OperationalSyncFailureService,
    private readonly usersService: UsersService,
    private readonly adminBroadcastService: AdminBroadcastService,
    private readonly presenceService: PresenceService,
    @InjectQueue(SYNC_QUEUES.SCHEDULER) private readonly schedulerQueue: Queue,
    @InjectQueue(SYNC_QUEUES.WEBHOOK_INGEST)
    private readonly webhookQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ORDERS_RECENT_RECONCILE)
    private readonly ordersRecentQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ORDERS_AUDIT_RECONCILE)
    private readonly ordersAuditQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ITEMS_RECONCILE)
    private readonly itemsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.VISITS_RECONCILE)
    private readonly visitsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ITEM_VISITS_REFRESH)
    private readonly itemVisitsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.PROMOTIONS_RECONCILE)
    private readonly promotionsRefreshQueue: Queue,
    @InjectQueue(SYNC_QUEUES.POST_PURCHASE_RECONCILE)
    private readonly postPurchaseReconcileQueue: Queue,
    @InjectQueue(SYNC_QUEUES.SHIPMENTS_RECONCILE)
    private readonly shipmentsReconcileQueue: Queue,
    @InjectQueue(SYNC_QUEUES.PROMOTION_MUTATIONS)
    private readonly promotionMutationsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_CORE)
    private readonly onboardingQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_ADS)
    private readonly adsBackfillQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS)
    private readonly shipmentsEnrichQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADS_RECONCILE)
    private readonly adsRefreshQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADS_AUDIT)
    private readonly adsAuditQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADS_LIVE_COST_REFRESH)
    private readonly adsLiveCostQueue: Queue,
    @InjectQueue(SYNC_QUEUES.SHOPEE_ADS_RECONCILE)
    private readonly shopeeAdsReconcileQueue: Queue,
    @InjectQueue(SYNC_QUEUES.SHOPEE_ADS_AUDIT)
    private readonly shopeeAdsAuditQueue: Queue,
    @InjectQueue(SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH)
    private readonly shopeeAdsLiveCostQueue: Queue,
    @InjectQueue(SYNC_QUEUES.SHOPEE_ADS_BACKFILL)
    private readonly shopeeAdsBackfillQueue: Queue,
    @InjectQueue(SYNC_QUEUES.POSITIONING_ANALYSIS)
    private readonly positioningAnalysisQueue: Queue,
    @InjectQueue(SYNC_QUEUES.SALES_DIGEST)
    private readonly salesDigestQueue: Queue,
    @InjectQueue(SYNC_QUEUES.SALE_NOTIFICATIONS)
    private readonly saleNotificationsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADMIN_BROADCAST)
    private readonly adminBroadcastQueue: Queue,
    @InjectQueue(SYNC_QUEUES.WEB_PUSH_DISPATCH)
    private readonly webPushQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADMIN_AUDIT)
    private readonly adminAuditQueue: Queue,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST)
    private readonly mercadoLivreWebhookQueue?: Queue,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST)
    private readonly shopeeWebhookQueue?: Queue,
    @Optional()
    @InjectQueue(SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST)
    private readonly promotionsWebhookQueue?: Queue,
  ) {}

  async getStats(): Promise<AdminStatsDto> {
    const cancelledStatuses = [...ORDER_CANCELLED_STATUSES];
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [
      totalUsers,
      usersWithMarketplace,
      totalAccounts,
      invalidTokenAccounts,
      totalOrders,
      totalItems,
      invalidTokenList,
      gmvPaid,
      gmvAllTime,
      gmvLast30d,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({
        where: { marketplaceAccounts: { some: { isActive: true } } },
      }),
      this.prisma.marketplaceAccount.count({ where: { isActive: true } }),
      this.prisma.marketplaceAccount.count({
        where: { tokenStatus: "invalid", isActive: true },
      }),
      this.prisma.order.count(),
      this.prisma.item.count(),
      this.prisma.marketplaceAccount.findMany({
        where: { tokenStatus: "invalid", isActive: true },
        take: 7,
        include: { user: { select: { email: true } } },
      }),
      this.prisma.order.aggregate({
        _sum: { totalAmount: true },
        _count: { _all: true },
        where: {
          currencyId: "BRL",
          status: { notIn: cancelledStatuses },
        },
      }),
      this.prisma.order.aggregate({
        _sum: { totalAmount: true },
        where: { currencyId: "BRL" },
      }),
      this.prisma.order.aggregate({
        _sum: { totalAmount: true },
        where: {
          currencyId: "BRL",
          status: { notIn: cancelledStatuses },
          dateCreated: { gte: thirtyDaysAgo },
        },
      }),
    ]);

    const queues = [
      this.schedulerQueue,
      this.webhookQueue,
      this.ordersRecentQueue,
      this.ordersAuditQueue,
      this.itemsQueue,
      this.visitsQueue,
      this.itemVisitsQueue,
      this.promotionsRefreshQueue,
      this.postPurchaseReconcileQueue,
      this.promotionMutationsQueue,
      this.onboardingQueue,
      this.adsBackfillQueue,
      this.shipmentsEnrichQueue,
      this.adsRefreshQueue,
      this.adsAuditQueue,
      this.adsLiveCostQueue,
      this.shopeeAdsReconcileQueue,
      this.shopeeAdsAuditQueue,
      this.shopeeAdsLiveCostQueue,
      this.shopeeAdsBackfillQueue,
      this.positioningAnalysisQueue,
      this.salesDigestQueue,
      this.adminBroadcastQueue,
      this.webPushQueue,
      this.adminAuditQueue,
    ];
    const jobCounts = await Promise.all(
      queues.map((q) => q.getJobCounts("completed")),
    );
    const jobsToday = jobCounts.reduce((sum, c) => sum + (c.completed ?? 0), 0);

    let redisStatus: "ok" | "error" = "ok";
    const redisMemoryMb: number | null = null;
    try {
      await this.cacheService.get("__health__");
    } catch {
      redisStatus = "error";
    }

    return {
      totalUsers,
      usersWithMarketplace,
      totalAccounts,
      invalidTokenAccounts,
      totalOrders,
      totalItems,
      ordersGmvBrl: gmvPaid._sum.totalAmount ?? 0,
      ordersGmvBrlAllTime: gmvAllTime._sum.totalAmount ?? 0,
      ordersCountPaid: gmvPaid._count._all,
      ordersGmvBrlLast30d: gmvLast30d._sum.totalAmount ?? 0,
      jobsToday,
      redisStatus,
      redisMemoryMb,
      invalidTokenList: invalidTokenList.map((a) => ({
        userEmail: a.user.email,
        marketplace: a.marketplace,
        tokenStatus: "invalid" as const,
      })),
    };
  }

  private get queueMap(): Record<string, Queue> {
    return {
      [SYNC_QUEUES.SCHEDULER]: this.schedulerQueue,
      [SYNC_QUEUES.WEBHOOK_INGEST]: this.webhookQueue,
      ...(this.mercadoLivreWebhookQueue
        ? {
            [SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST]:
              this.mercadoLivreWebhookQueue,
          }
        : {}),
      ...(this.shopeeWebhookQueue
        ? { [SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST]: this.shopeeWebhookQueue }
        : {}),
      ...(this.promotionsWebhookQueue
        ? {
            [SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST]:
              this.promotionsWebhookQueue,
          }
        : {}),
      [SYNC_QUEUES.ORDERS_RECENT_RECONCILE]: this.ordersRecentQueue,
      [SYNC_QUEUES.ORDERS_AUDIT_RECONCILE]: this.ordersAuditQueue,
      [SYNC_QUEUES.ITEMS_RECONCILE]: this.itemsQueue,
      [SYNC_QUEUES.VISITS_RECONCILE]: this.visitsQueue,
      [SYNC_QUEUES.ITEM_VISITS_REFRESH]: this.itemVisitsQueue,
      [SYNC_QUEUES.PROMOTIONS_RECONCILE]: this.promotionsRefreshQueue,
      [SYNC_QUEUES.POST_PURCHASE_RECONCILE]: this.postPurchaseReconcileQueue,
      [SYNC_QUEUES.SHIPMENTS_RECONCILE]: this.shipmentsReconcileQueue,
      [SYNC_QUEUES.PROMOTION_MUTATIONS]: this.promotionMutationsQueue,
      [SYNC_QUEUES.ONBOARDING_CORE]: this.onboardingQueue,
      [SYNC_QUEUES.ONBOARDING_HISTORY_ADS]: this.adsBackfillQueue,
      [SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS]: this.shipmentsEnrichQueue,
      [SYNC_QUEUES.ADS_RECONCILE]: this.adsRefreshQueue,
      [SYNC_QUEUES.ADS_AUDIT]: this.adsAuditQueue,
      [SYNC_QUEUES.ADS_LIVE_COST_REFRESH]: this.adsLiveCostQueue,
      [SYNC_QUEUES.SHOPEE_ADS_RECONCILE]: this.shopeeAdsReconcileQueue,
      [SYNC_QUEUES.SHOPEE_ADS_AUDIT]: this.shopeeAdsAuditQueue,
      [SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH]: this.shopeeAdsLiveCostQueue,
      [SYNC_QUEUES.SHOPEE_ADS_BACKFILL]: this.shopeeAdsBackfillQueue,
      [SYNC_QUEUES.POSITIONING_ANALYSIS]: this.positioningAnalysisQueue,
      [SYNC_QUEUES.SALES_DIGEST]: this.salesDigestQueue,
      [SYNC_QUEUES.SALE_NOTIFICATIONS]: this.saleNotificationsQueue,
      [SYNC_QUEUES.ADMIN_BROADCAST]: this.adminBroadcastQueue,
      [SYNC_QUEUES.WEB_PUSH_DISPATCH]: this.webPushQueue,
      [SYNC_QUEUES.ADMIN_AUDIT]: this.adminAuditQueue,
    };
  }

  private listManagedQueues(): Array<{ name: SyncQueueName; queue: Queue }> {
    return [
      { name: SYNC_QUEUES.SCHEDULER, queue: this.schedulerQueue },
      { name: SYNC_QUEUES.WEBHOOK_INGEST, queue: this.webhookQueue },
      ...(this.mercadoLivreWebhookQueue
        ? [
            {
              name: SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
              queue: this.mercadoLivreWebhookQueue,
            },
          ]
        : []),
      ...(this.shopeeWebhookQueue
        ? [
            {
              name: SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST,
              queue: this.shopeeWebhookQueue,
            },
          ]
        : []),
      ...(this.promotionsWebhookQueue
        ? [
            {
              name: SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
              queue: this.promotionsWebhookQueue,
            },
          ]
        : []),
      {
        name: SYNC_QUEUES.ORDERS_RECENT_RECONCILE,
        queue: this.ordersRecentQueue,
      },
      {
        name: SYNC_QUEUES.ORDERS_AUDIT_RECONCILE,
        queue: this.ordersAuditQueue,
      },
      { name: SYNC_QUEUES.ITEMS_RECONCILE, queue: this.itemsQueue },
      { name: SYNC_QUEUES.VISITS_RECONCILE, queue: this.visitsQueue },
      { name: SYNC_QUEUES.ITEM_VISITS_REFRESH, queue: this.itemVisitsQueue },
      {
        name: SYNC_QUEUES.PROMOTIONS_RECONCILE,
        queue: this.promotionsRefreshQueue,
      },
      {
        name: SYNC_QUEUES.POST_PURCHASE_RECONCILE,
        queue: this.postPurchaseReconcileQueue,
      },
      {
        name: SYNC_QUEUES.SHIPMENTS_RECONCILE,
        queue: this.shipmentsReconcileQueue,
      },
      {
        name: SYNC_QUEUES.PROMOTION_MUTATIONS,
        queue: this.promotionMutationsQueue,
      },
      { name: SYNC_QUEUES.ONBOARDING_CORE, queue: this.onboardingQueue },
      {
        name: SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
        queue: this.adsBackfillQueue,
      },
      {
        name: SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
        queue: this.shipmentsEnrichQueue,
      },
      { name: SYNC_QUEUES.ADS_RECONCILE, queue: this.adsRefreshQueue },
      { name: SYNC_QUEUES.ADS_AUDIT, queue: this.adsAuditQueue },
      { name: SYNC_QUEUES.ADS_LIVE_COST_REFRESH, queue: this.adsLiveCostQueue },
      {
        name: SYNC_QUEUES.SHOPEE_ADS_RECONCILE,
        queue: this.shopeeAdsReconcileQueue,
      },
      {
        name: SYNC_QUEUES.SHOPEE_ADS_AUDIT,
        queue: this.shopeeAdsAuditQueue,
      },
      {
        name: SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH,
        queue: this.shopeeAdsLiveCostQueue,
      },
      {
        name: SYNC_QUEUES.SHOPEE_ADS_BACKFILL,
        queue: this.shopeeAdsBackfillQueue,
      },
      {
        name: SYNC_QUEUES.POSITIONING_ANALYSIS,
        queue: this.positioningAnalysisQueue,
      },
      { name: SYNC_QUEUES.SALES_DIGEST, queue: this.salesDigestQueue },
      {
        name: SYNC_QUEUES.SALE_NOTIFICATIONS,
        queue: this.saleNotificationsQueue,
      },
      { name: SYNC_QUEUES.ADMIN_BROADCAST, queue: this.adminBroadcastQueue },
      { name: SYNC_QUEUES.WEB_PUSH_DISPATCH, queue: this.webPushQueue },
      { name: SYNC_QUEUES.ADMIN_AUDIT, queue: this.adminAuditQueue },
    ];
  }

  private mapFailedQueueJob(queueName: string, job: Job): FailedJobDto {
    const data = job.data as Record<string, unknown>;
    return {
      id: String(job.id),
      queue: queueName,
      source: this.inferJobSource(queueName),
      phase: this.inferJobPhase(queueName, data),
      status: "failed",
      marketplaceAccountId: this.extractMarketplaceAccountId(data),
      userId: this.extractUserId(data),
      failedReason: job.failedReason ?? "Unknown error",
      parentContext: this.inferParentContext(queueName, job),
      correlationKey: this.buildCorrelationKey(queueName, job),
      stacktrace: job.stacktrace ?? [],
      data,
      timestamp: job.timestamp,
      attemptsMade: job.attemptsMade,
      startedAt: job.processedOn ?? null,
      finishedAt: job.finishedOn ?? null,
      durationMs:
        job.processedOn && job.finishedOn
          ? job.finishedOn - job.processedOn
          : null,
      delayMs: job.delay,
    };
  }

  async getQueues(): Promise<AdminQueuesDto> {
    const last24Hours = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const queues = this.listManagedQueues();

    const counts = await Promise.all(
      queues.map(async ({ name, queue }) => {
        const [c, activeJobs, delayedJobs] = await Promise.all([
          queue.getJobCounts(
            "active",
            "waiting",
            "prioritized",
            "delayed",
            "failed",
            "completed",
          ),
          queue.getActive(),
          queue.getDelayed(),
        ]);
        const totalFailed = c.failed ?? 0;
        const canScanLegacyActions =
          ACCOUNT_ACTION_FAILURE_QUEUE_NAMES.has(name) &&
          totalFailed > 0 &&
          totalFailed <= ACCOUNT_ACTION_LEGACY_SCAN_LIMIT;
        const failedJobs = canScanLegacyActions
          ? await queue.getFailed(0, totalFailed - 1)
          : [];
        const processedLast24h = WEBHOOK_QUEUE_NAMES.has(name)
          ? await this.syncEventService.countForAdmin({
              queueName: name,
              source: "webhook",
              eventType: "job_completed",
              status: "completed",
              from: last24Hours,
            })
          : null;
        return {
          name,
          active: c.active ?? 0,
          waiting: (c.waiting ?? 0) + (c.prioritized ?? 0),
          delayed: c.delayed ?? 0,
          failed: canScanLegacyActions
            ? countVisibleFailedJobs(totalFailed, failedJobs)
            : totalFailed,
          completed: c.completed ?? 0,
          completedRetained: c.completed ?? 0,
          processedLast24h,
          activeJobs: activeJobs.map((j) => this.mapActiveQueueJob(name, j)),
          delayedJobs: delayedJobs.map((j) => this.mapDelayedQueueJob(name, j)),
        };
      }),
    );

    const failedPerQueue = await Promise.all(
      queues.map(async ({ name, queue }) => {
        const jobs = await queue.getFailed(0, 19);
        return jobs
          .filter((job) => !isHandledMarketplaceActionFailure(job))
          .map((job) => this.mapFailedQueueJob(name, job));
      }),
    );

    const recentFailedJobs = failedPerQueue
      .flat()
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 20);

    return { queues: counts, recentFailedJobs };
  }

  async getFailedJobs(page = 1, pageSize = 20): Promise<AdminFailedJobsDto> {
    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const safePageSize =
      Number.isFinite(pageSize) && pageSize > 0
        ? Math.min(Math.floor(pageSize), 100)
        : 20;
    const windowPerQueue = 100;
    const queues = this.listManagedQueues();

    const failedCounts = await Promise.all(
      queues.map(async ({ name, queue }) => {
        const counts = await queue.getJobCounts("failed");
        return { name, count: counts.failed ?? 0 };
      }),
    );
    const failedPerQueue = await Promise.all(
      queues.map(async ({ name, queue }, index) => {
        const totalFailed = failedCounts[index]?.count ?? 0;
        const scanAll =
          ACCOUNT_ACTION_FAILURE_QUEUE_NAMES.has(name) &&
          totalFailed > 0 &&
          totalFailed <= ACCOUNT_ACTION_LEGACY_SCAN_LIMIT;
        return {
          name,
          scanAll,
          jobs:
            totalFailed === 0
              ? []
              : await queue.getFailed(
                  0,
                  scanAll ? totalFailed - 1 : windowPerQueue - 1,
                ),
        };
      }),
    );

    const handledMarketplaceActions = failedPerQueue.reduce(
      (count, entry) =>
        count +
        (entry.scanAll
          ? entry.jobs.filter(isHandledMarketplaceActionFailure).length
          : 0),
      0,
    );
    const visibleFailures = failedPerQueue
      .flatMap((entry) =>
        entry.jobs
          .filter(
            (job) => !entry.scanAll || !isHandledMarketplaceActionFailure(job),
          )
          .map((job) => this.mapFailedQueueJob(entry.name, job)),
      )
      .sort((a, b) => b.timestamp - a.timestamp);
    const total = Math.max(
      0,
      failedCounts.reduce((sum, entry) => sum + entry.count, 0) -
        handledMarketplaceActions,
    );
    const jobs = visibleFailures.slice(
      (safePage - 1) * safePageSize,
      safePage * safePageSize,
    );

    return {
      jobs,
      total,
      page: safePage,
      pageSize: safePageSize,
    };
  }

  async getSchedulers(): Promise<AdminSchedulersDto> {
    const [
      counts,
      activeJobs,
      schedulers,
      recentExecutions,
      summaryRows,
      schedulerConfigs,
    ] = await Promise.all([
      this.schedulerQueue.getJobCounts(
        "active",
        "waiting",
        "delayed",
        "failed",
        "completed",
      ),
      this.schedulerQueue.getActive(),
      this.schedulerQueue.getJobSchedulers(0, 50, true),
      this.schedulerExecutionService.findRecent(100),
      this.schedulerExecutionService.summarizeLast24Hours(),
      this.prisma.schedulerConfig.findMany(),
    ]);
    const schedulerConfigMap = new Map(
      schedulerConfigs.map((config) => [config.schedulerName, config]),
    );

    const activeNames = new Set(
      activeJobs
        .map((job) => {
          const data = job.data as Record<string, unknown>;
          return typeof data.schedulerName === "string"
            ? data.schedulerName
            : job.name;
        })
        .filter((name): name is string => typeof name === "string"),
    );
    const latestExecutionByScheduler = new Map<
      string,
      AdminSchedulerExecutionDto
    >();
    for (const execution of recentExecutions) {
      if (!latestExecutionByScheduler.has(execution.schedulerName)) {
        latestExecutionByScheduler.set(
          execution.schedulerName,
          this.mapSchedulerExecution(execution),
        );
      }
    }

    const summaryByScheduler = new Map<
      string,
      {
        total: number;
        completed: number;
        skipped: number;
        failed: number;
        running: number;
        jobsEnqueued: number;
      }
    >();

    for (const row of summaryRows) {
      const current = summaryByScheduler.get(row.schedulerName) ?? {
        total: 0,
        completed: 0,
        skipped: 0,
        failed: 0,
        running: 0,
        jobsEnqueued: 0,
      };

      current.total += row.count;
      current.jobsEnqueued += row.jobsEnqueued ?? 0;
      if (row.status === "completed") current.completed += row.count;
      else if (row.status === "skipped") current.skipped += row.count;
      else if (row.status === "failed" || row.status === "stalled") {
        current.failed += row.count;
      } else if (row.status === "running") current.running += row.count;

      summaryByScheduler.set(row.schedulerName, current);
    }

    const rows: AdminSchedulerStatusRowDto[] =
      OPERATIONAL_SCHEDULER_DEFINITIONS.map((definition) =>
        this.mapSchedulerStatusRow(
          definition,
          schedulerConfigMap.get(definition.name)?.enabled ?? true,
          schedulers.filter((scheduler) =>
            this.matchesSchedulerDefinition(definition.name, scheduler),
          ),
          activeNames,
          latestExecutionByScheduler,
          summaryByScheduler,
        ),
      );

    return {
      queue: {
        active: counts.active ?? 0,
        waiting: counts.waiting ?? 0,
        delayed: counts.delayed ?? 0,
        failed: counts.failed ?? 0,
        completed: counts.completed ?? 0,
      },
      schedulers: rows,
      recentExecutions: recentExecutions.map((execution) =>
        this.mapSchedulerExecution(execution),
      ),
    };
  }

  async getSyncEvents(
    filters: {
      marketplaceAccountId?: string;
      userId?: string;
      marketplace?: Marketplace;
      queueName?: string;
      source?: string;
      phase?: string;
      eventType?: string;
      status?: string;
      jobId?: string;
      from?: string;
      to?: string;
    },
    page = 1,
    pageSize = 50,
  ): Promise<AdminSyncEventsDto> {
    const normalizedFilters = {
      ...(filters.marketplaceAccountId && {
        marketplaceAccountId: filters.marketplaceAccountId,
      }),
      ...(filters.userId && { userId: filters.userId }),
      ...(filters.marketplace && { marketplace: filters.marketplace }),
      ...(filters.queueName && { queueName: filters.queueName }),
      ...(filters.source && { source: filters.source }),
      ...(filters.phase && { phase: filters.phase }),
      ...(filters.eventType && { eventType: filters.eventType }),
      ...(filters.status && { status: filters.status }),
      ...(filters.jobId && { jobId: filters.jobId }),
      ...(filters.from && { from: new Date(filters.from) }),
      ...(filters.to && { to: new Date(filters.to) }),
    };

    const [events, total, summary] = await Promise.all([
      this.syncEventService.findForAdmin(normalizedFilters, page, pageSize),
      this.syncEventService.countForAdmin(normalizedFilters),
      this.syncEventService.summarizeForAdmin(normalizedFilters),
    ]);

    return {
      events: events.map((event) => this.mapSyncEvent(event)),
      total,
      page,
      pageSize,
      statusSummary: summary.map((row) => ({
        status: row.status,
        count: row._count._all,
      })),
    };
  }

  async getAuditEvents(
    query: AdminAuditEventsQueryDto,
  ): Promise<AdminAuditEventsDto> {
    const filters = {
      ...(query.actorUserId && { actorUserId: query.actorUserId }),
      ...(query.action && { action: query.action }),
      ...(query.targetType && { targetType: query.targetType }),
      ...(query.targetId && { targetId: query.targetId }),
      ...(query.outcome && { outcome: query.outcome }),
      ...(query.source && { source: query.source }),
      ...(query.from && { from: new Date(query.from) }),
      ...(query.to && { to: new Date(query.to) }),
    };
    const [events, total, summary] = await Promise.all([
      this.auditEventService.findForAdmin(filters, query.page, query.pageSize),
      this.auditEventService.countForAdmin(filters),
      this.auditEventService.summarizeOutcomes(filters),
    ]);

    return {
      events: events.map((event) => ({
        id: event.id,
        operationId: event.operationId,
        sequence: event.sequence,
        actorType: event.actorType,
        actorUserId: event.actorUserId,
        actorRole: event.actorRole,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        outcome: event.outcome,
        reason: event.reason,
        requestId: event.requestId,
        traceId: event.traceId,
        source: event.source,
        requestedChange: event.requestedChange,
        beforeState: event.beforeState,
        afterState: event.afterState,
        metadata: event.metadata,
        integrityHash: event.integrityHash,
        integrityKeyId: event.integrityKeyId,
        integrityStatus: event.integrityStatus,
        occurredAt: event.occurredAt,
        expiresAt: event.expiresAt,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      outcomeSummary: summary.map((row) => ({
        outcome: row.outcome,
        count: row._count._all,
      })),
    };
  }

  async getWorkerJobExecutions(
    query: AdminWorkerJobExecutionsQueryDto,
  ): Promise<AdminWorkerJobExecutionsDto> {
    const filters = {
      ...(query.queueName && { queueName: query.queueName }),
      ...(query.jobId && { jobId: query.jobId }),
      ...(query.jobName && { jobName: query.jobName }),
      ...(query.marketplaceAccountId && {
        marketplaceAccountId: query.marketplaceAccountId,
      }),
      ...(query.status && { status: query.status }),
      ...(query.source && { source: query.source }),
      ...(query.phase && { phase: query.phase }),
      ...(query.from && { from: new Date(query.from) }),
      ...(query.to && { to: new Date(query.to) }),
    };
    const [executions, total, summary] = await Promise.all([
      this.workerJobExecutionService.findForAdmin(
        filters,
        query.page,
        query.pageSize,
      ),
      this.workerJobExecutionService.countForAdmin(filters),
      this.workerJobExecutionService.summarizeStatuses(filters),
    ]);

    return {
      executions: executions.map((execution) => ({
        id: execution.id,
        queueName: execution.queueName,
        jobId: execution.jobId,
        jobName: execution.jobName,
        attempt: execution.attempt,
        status: execution.status,
        marketplaceAccountId: execution.marketplaceAccountId,
        marketplace: execution.marketplace,
        source: execution.source,
        phase: execution.phase,
        workerInstanceId: execution.workerInstanceId,
        serviceVersion: execution.serviceVersion,
        traceId: execution.traceId,
        errorType: execution.errorType,
        errorMessage: execution.errorMessage,
        errorStack: execution.errorStack,
        metadata: execution.metadata,
        startedAt: execution.startedAt,
        finishedAt: execution.finishedAt,
        durationMs: execution.durationMs,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      statusSummary: summary.map((row) => ({
        status: row.status,
        count: row._count._all,
      })),
    };
  }

  getWorkerHeartbeats() {
    const staleAfterSeconds = readPositiveIntegerEnv(
      "WORKER_HEARTBEAT_STALE_SECONDS",
      90,
    );
    return this.workerHeartbeatService.listStatus(staleAfterSeconds * 1_000);
  }

  async getUsers(filters: {
    search?: string;
    role?: SystemRole;
    hasMarketplace?: boolean;
    page: number;
    pageSize: number;
  }): Promise<AdminUserListDto> {
    const [{ users, total }, activeUsers] = await Promise.all([
      this.usersService.findMany(filters),
      this.presenceService.listActiveUsers(),
    ]);
    const presenceByUserId = new Map(
      activeUsers.map((presence) => [presence.id, presence]),
    );

    return {
      users: users.map((u) => {
        const presence = presenceByUserId.get(u.id);
        return {
          id: u.id,
          name: u.name,
          email: u.email,
          phoneNumber: u.phoneNumber ?? null,
          emailVerifiedAt: u.emailVerifiedAt ?? null,
          timezone: u.timezone,
          role: u.role,
          createdAt: u.createdAt,
          marketplaceAccounts: u.marketplaceAccounts ?? [],
          presence: presence
            ? {
                isOnline: true,
                isMember: presence.isMember,
                ownerId: presence.ownerId,
                ownerName: presence.ownerName,
                activeConnections: presence.activeConnections,
                connectedAt: presence.connectedAt,
                lastSeenAt: presence.lastSeenAt,
                currentPaths: presence.currentPaths,
              }
            : null,
        };
      }),
      total,
      page: filters.page,
      pageSize: filters.pageSize,
    };
  }

  async getPresence(): Promise<AdminPresenceDto> {
    const activeUsers = await this.presenceService.listActiveUsers();
    if (activeUsers.length === 0) {
      return {
        users: [],
        totalUsers: 0,
        totalConnections: 0,
        generatedAt: new Date().toISOString(),
      };
    }

    const connectedUserIds = activeUsers.map((user) => user.id);
    const ownerIds = activeUsers
      .map((user) => user.ownerId)
      .filter((ownerId): ownerId is string => Boolean(ownerId));
    const lookupIds = Array.from(new Set([...connectedUserIds, ...ownerIds]));

    const users = await this.prisma.user.findMany({
      where: { id: { in: lookupIds } },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        marketplaceAccounts: {
          where: { isActive: true },
          select: {
            id: true,
            marketplace: true,
            externalId: true,
            sellerName: true,
            isActive: true,
            syncStatus: true,
            tokenStatus: true,
          },
          orderBy: [{ marketplace: "asc" }, { createdAt: "asc" }],
        },
      },
    });

    const userById = new Map(users.map((user) => [user.id, user]));
    const rows: AdminPresenceUserDto[] = activeUsers.map((presence) => {
      const user = userById.get(presence.id);
      const owner = presence.ownerId
        ? userById.get(presence.ownerId)
        : undefined;
      const ownerName = owner?.name ?? presence.ownerName;
      return {
        id: presence.id,
        name: user?.name ?? presence.email,
        email: user?.email ?? presence.email,
        role: user?.role ?? "USER",
        isMember: presence.isMember,
        ownerId: presence.ownerId,
        ownerName: ownerName ?? null,
        ownerEmail: owner?.email ?? null,
        ownerMarketplaces:
          owner?.marketplaceAccounts ?? user?.marketplaceAccounts ?? [],
        activeConnections: presence.activeConnections,
        connectedAt: presence.connectedAt,
        lastSeenAt: presence.lastSeenAt,
        currentPaths: presence.currentPaths,
        userAgents: presence.userAgents,
        ips: presence.ips,
      };
    });

    return {
      users: rows,
      totalUsers: rows.length,
      totalConnections: rows.reduce(
        (sum, row) => sum + row.activeConnections,
        0,
      ),
      generatedAt: new Date().toISOString(),
    };
  }

  previewEmail(dto: AdminEmailPreviewDto) {
    return this.adminBroadcastService.preview({
      bodyHtml: dto.bodyHtml,
      useBrandedLayout: dto.useBrandedLayout,
      recipientMode: dto.recipientMode,
      userIds: dto.userIds,
    });
  }

  sendEmailBroadcast(dto: AdminEmailSendDto, adminUserId: string) {
    return this.adminBroadcastService.enqueueSend(
      {
        subject: dto.subject,
        bodyHtml: dto.bodyHtml,
        useBrandedLayout: dto.useBrandedLayout,
        recipientMode: dto.recipientMode,
        userIds: dto.userIds,
        sender: dto.sender,
        replyTo: dto.replyTo,
      },
      adminUserId,
    );
  }

  async countEmailRecipients(
    recipientMode: "all" | "selected",
    userIds?: string[],
  ): Promise<{ recipientCount: number; skippedCount: number }> {
    const result = await this.adminBroadcastService.resolveRecipients({
      recipientMode,
      userIds,
    });

    return {
      recipientCount: result.recipients.length,
      skippedCount: result.skippedRecipients.length,
    };
  }

  async getOperationalFailures(
    filters: {
      marketplaceAccountId?: string;
      userId?: string;
      marketplace?: Marketplace;
      queueName?: string;
      source?: string;
      phase?: string;
      status?: string;
      classification?: string;
      resourceType?: string;
      isSystemic?: boolean;
      from?: string;
      to?: string;
    },
    page = 1,
    pageSize = 50,
  ): Promise<AdminOperationalSyncFailuresDto> {
    const normalizedFilters = {
      ...(filters.marketplaceAccountId && {
        marketplaceAccountId: filters.marketplaceAccountId,
      }),
      ...(filters.userId && { userId: filters.userId }),
      ...(filters.marketplace && { marketplace: filters.marketplace }),
      ...(filters.queueName && { queueName: filters.queueName }),
      ...(filters.source && { source: filters.source }),
      ...(filters.phase && { phase: filters.phase }),
      ...(filters.status && { status: filters.status }),
      ...(filters.classification && { classification: filters.classification }),
      ...(filters.resourceType && { resourceType: filters.resourceType }),
      ...(filters.isSystemic !== undefined && {
        isSystemic: filters.isSystemic,
      }),
      ...(filters.from && { from: new Date(filters.from) }),
      ...(filters.to && { to: new Date(filters.to) }),
    };

    const [failures, total, summary] = await Promise.all([
      this.operationalSyncFailureService.findForAdmin(
        normalizedFilters,
        page,
        pageSize,
      ),
      this.operationalSyncFailureService.countForAdmin(normalizedFilters),
      this.operationalSyncFailureService.summarizeForAdmin(normalizedFilters),
    ]);

    return {
      failures: failures.map((failure) => this.mapOperationalFailure(failure)),
      total,
      page,
      pageSize,
      statusSummary: summary.map((row) => ({
        status: row.status,
        count: row._count._all,
      })),
    };
  }

  async retryOperationalFailures(ids: string[], note?: string): Promise<void> {
    const failures = await this.operationalSyncFailureService.findByIds(ids);
    await this.operationalSyncFailureService.markRetrying(ids, null);

    for (const failure of failures) {
      const retryQueueName =
        typeof (failure.retryPayload as Record<string, unknown> | null)
          ?.__queueName === "string"
          ? ((failure.retryPayload as Record<string, unknown>)
              .__queueName as string)
          : failure.queueName;
      const queue = this.queueMap[retryQueueName];
      if (!queue) {
        throw new BadRequestException(`Fila ${retryQueueName} não encontrada`);
      }
      if (!failure.retryPayload || typeof failure.retryPayload !== "object") {
        throw new BadRequestException(
          `Falha ${failure.id} não possui payload de retry manual`,
        );
      }

      const retryPayload = {
        ...(failure.retryPayload as Record<string, unknown>),
        manualFailureId: failure.id,
      };

      await queue.add(retryQueueName, retryPayload, {
        jobId: `manual-failure-retry-${failure.id}-${Date.now()}`,
        removeOnComplete: 10,
        removeOnFail: false,
      });
    }
  }

  async ignoreOperationalFailures(ids: string[], note?: string): Promise<void> {
    await this.operationalSyncFailureService.markIgnored(ids, null, note);
  }

  async discardOperationalFailures(
    ids: string[],
    note?: string,
  ): Promise<void> {
    await this.operationalSyncFailureService.markDiscarded(ids, null, note);
  }

  async retryJob(queueName: string, jobId: string): Promise<void> {
    const queue = this.queueMap[queueName];
    if (!queue) throw new Error(`Queue ${queueName} not found`);
    const job = await queue.getJob(jobId);
    if (!job) throw new Error(`Job ${jobId} not found`);
    await job.retry("failed");
  }

  async stopJob(queueName: string, jobId: string): Promise<void> {
    this.assertQueueJobsMayBeRemoved(queueName);
    const queue = this.queueMap[queueName];
    if (!queue) throw new Error(`Queue ${queueName} not found`);
    const job = await queue.getJob(jobId);
    if (!job) throw new Error(`Job ${jobId} not found`);
    await job.remove();
  }

  async clearUserCache(userId: string): Promise<{ cleared: number }> {
    // Padrões de cache por userId (dashboard e ads API)
    const patterns = [`dashboard:${userId}:*`, `ads:${userId}:*`];

    // Também limpa cache ML-level (por advertiserId) de todas as contas do usuário
    const accounts = await this.prisma.marketplaceAccount.findMany({
      where: { userId, isActive: true },
      select: { advertiserId: true },
    });
    for (const account of accounts) {
      if (account.advertiserId) {
        patterns.push(`ml:ads_campaign:${account.advertiserId}:*`);
        patterns.push(`ml:ads_item:${account.advertiserId}:*`);
      }
    }

    await Promise.all(patterns.map((p) => this.cacheService.delPattern(p)));
    return { cleared: patterns.length };
  }

  async forceSync(
    userId: string,
    dateFrom?: string,
    dateTo?: string,
    marketplaceAccountId?: string,
  ): Promise<void> {
    if ((dateFrom && !dateTo) || (!dateFrom && dateTo)) {
      throw new BadRequestException(
        "dateFrom e dateTo devem ser enviados juntos",
      );
    }

    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw new BadRequestException("dateFrom não pode ser maior que dateTo");
    }

    const [user, accounts] = await Promise.all([
      this.usersService.findById(userId),
      marketplaceAccountId
        ? this.resolveForceSyncAccount(userId, marketplaceAccountId)
        : this.marketplaceAccountService
            .findAllByUserId(userId)
            .then((rows) => rows.filter((account) => account.isActive)),
    ]);

    if (!user) {
      throw new NotFoundException("Usuário não encontrado");
    }

    let utcDateFrom: string | undefined;
    let utcDateTo: string | undefined;

    if (dateFrom && dateTo) {
      const { fromZonedTime } = await import("date-fns-tz");
      const tz = user.timezone ?? "America/Sao_Paulo";
      utcDateFrom = fromZonedTime(`${dateFrom}T00:00:00`, tz).toISOString();
      utcDateTo = fromZonedTime(`${dateTo}T23:59:59.999`, tz).toISOString();
    }

    for (const account of accounts) {
      const resetAnchorStartedAt = utcDateTo ? new Date(utcDateTo) : new Date();
      await this.onboardingStateService.resetForFullSync(
        account.id,
        account.marketplace,
        resetAnchorStartedAt,
      );
      await this.marketplaceAccountService.updateSyncStatus(
        account.id,
        "pending",
        0,
      );

      await this.onboardingQueue.add(
        SYNC_QUEUES.ONBOARDING_CORE,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          strategy: "full",
          ...(utcDateFrom && utcDateTo
            ? { dateFrom: utcDateFrom, dateTo: utcDateTo }
            : {}),
        },
        {
          jobId: `admin-sync-${account.id}-${Date.now()}`,
          attempts: 3,
          backoff: { type: "exponential", delay: 5000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    }
  }

  private async resolveForceSyncAccount(
    userId: string,
    marketplaceAccountId: string,
  ) {
    const account =
      await this.marketplaceAccountService.findById(marketplaceAccountId);
    if (!account || account.userId !== userId || !account.isActive) {
      throw new NotFoundException(
        "Conta marketplace ativa não encontrada para este usuário",
      );
    }
    return [account];
  }

  async enqueueVisitsBackfill(dto: VisitsBackfillDto): Promise<{
    queued: number;
    queueName: string;
    dateFrom: string;
    dateTo: string;
    marketplaceAccountId: string | null;
  }> {
    this.assertDateKey(dto.dateFrom, "dateFrom");
    this.assertDateKey(dto.dateTo, "dateTo");
    const days = this.countInclusiveDays(dto.dateFrom, dto.dateTo);
    if (days <= 0) {
      throw new BadRequestException("dateFrom não pode ser maior que dateTo");
    }
    if (days > 150) {
      throw new BadRequestException(
        "Backfill de visitas aceita no máximo 150 dias por execução",
      );
    }

    const accounts = dto.marketplaceAccountId
      ? [
          await this.marketplaceAccountRepository.findById(
            dto.marketplaceAccountId,
          ),
        ]
      : await this.marketplaceAccountRepository.findEligibleForVisitsBackfill(
          dto.includeSyncing ?? false,
        );
    const eligibleAccounts = accounts.filter((account) => {
      if (!account) return false;
      if (!account.isActive) return false;
      if (!dto.includeSyncing && account.syncStatus === "syncing") return false;
      return true;
    });

    for (const account of eligibleAccounts) {
      const jobKey = `${Date.now()}-${account.id}`;
      await this.visitsQueue.add(
        SYNC_QUEUES.VISITS_RECONCILE,
        {
          marketplaceAccountId: account.id,
          marketplace: account.marketplace,
          mode: "range",
          dateFromKey: dto.dateFrom,
          dateToKey: dto.dateTo,
          triggerSource: "admin_backfill",
        },
        {
          jobId: `visits-backfill-${dto.dateFrom}-${dto.dateTo}-${jobKey}`,
          attempts: 3,
          backoff: { type: "exponential", delay: 30_000 },
          removeOnComplete: 30,
          removeOnFail: 20,
          delay: Math.random() * VISITS_BACKFILL_JITTER_MS,
        },
      );
    }

    return {
      queued: eligibleAccounts.length,
      queueName: SYNC_QUEUES.VISITS_RECONCILE,
      dateFrom: dto.dateFrom,
      dateTo: dto.dateTo,
      marketplaceAccountId: dto.marketplaceAccountId ?? null,
    };
  }

  async enqueueShopeeAdsBackfill(dto: ShopeeAdsBackfillDto): Promise<{
    queued: number;
    queueName: string;
    marketplaceAccountId: string;
    chunks: Array<{ dateFrom: string; dateTo: string }>;
  }> {
    this.assertDateKey(dto.dateFrom, "dateFrom");
    this.assertDateKey(dto.dateTo, "dateTo");
    if (dto.dateFrom > dto.dateTo) {
      throw new BadRequestException("dateFrom não pode ser maior que dateTo");
    }

    const todayKey = formatInTimeZone(
      new Date(),
      "America/Sao_Paulo",
      "yyyy-MM-dd",
    );
    const oldestAllowed = this.subtractUtcMonths(
      todayKey,
      SHOPEE_ADS_BACKFILL_MAX_MONTHS,
    );
    if (dto.dateFrom < oldestAllowed || dto.dateTo >= todayKey) {
      throw new BadRequestException(
        "Backfill Shopee Ads deve estar fechado e limitado aos últimos seis meses",
      );
    }

    const account = await this.marketplaceAccountRepository.findById(
      dto.marketplaceAccountId,
    );
    if (
      !account ||
      account.marketplace !== Marketplace.SHOPEE ||
      !account.isActive ||
      account.actionRequiredReason ||
      account.billingSuspendedAt
    ) {
      throw new NotFoundException(
        "Conta Shopee ativa e elegível não encontrada",
      );
    }
    const connection =
      await this.marketplaceAdsConnectionRepository.findActiveByMarketplaceAccountId(
        account.id,
      );
    if (!connection) {
      throw new BadRequestException(
        "Conexão Shopee Ads validada não encontrada",
      );
    }

    const chunks = this.splitDateRange(
      dto.dateFrom,
      dto.dateTo,
      SHOPEE_ADS_BACKFILL_CHUNK_DAYS,
    );
    for (const chunk of chunks) {
      await this.shopeeAdsBackfillQueue.add(
        SYNC_QUEUES.SHOPEE_ADS_BACKFILL,
        {
          marketplaceAccountId: account.id,
          dateFromKey: chunk.dateFrom,
          dateToKey: chunk.dateTo,
          stage: "account",
        },
        {
          jobId: [
            "shopee",
            "backfill",
            account.id,
            chunk.dateFrom,
            chunk.dateTo,
            "account",
            0,
            "all-days",
            "scope",
            "no-account-run",
            "no-campaign-run",
            "no-item-run",
          ].join("-"),
          attempts: 4,
          backoff: { type: "exponential", delay: 60_000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    }

    return {
      queued: chunks.length,
      queueName: SYNC_QUEUES.SHOPEE_ADS_BACKFILL,
      marketplaceAccountId: account.id,
      chunks,
    };
  }

  async getQueueConfigs(): Promise<QueueConfigDto[]> {
    return this.prisma.queueConfig.findMany({
      orderBy: { queueName: "asc" },
    });
  }

  async getSchedulerConfigs(): Promise<SchedulerConfigDto[]> {
    const configs = await this.prisma.schedulerConfig.findMany({
      orderBy: { schedulerName: "asc" },
    });

    const configMap = new Map(
      configs.map((config) => [config.schedulerName, config]),
    );

    return SCHEDULER_DEFINITIONS.map((definition) => {
      const existing = configMap.get(definition.name);
      return {
        schedulerName: definition.name,
        patterns: existing?.patterns ?? definition.defaultPatterns,
        enabled: existing?.enabled ?? true,
        updatedAt: existing?.updatedAt ?? new Date(0),
      };
    });
  }

  async runSchedulerNow(schedulerName: string): Promise<{ jobId: string }> {
    const definition = SCHEDULER_DEFINITIONS.find(
      (entry) => entry.name === schedulerName,
    );
    if (!definition) {
      throw new BadRequestException(
        `Scheduler ${schedulerName} não é configurável`,
      );
    }

    const jobId = `manual-${schedulerName}-${Date.now()}`;
    const force = schedulerName === SALES_DIGEST_DISPATCH_SCHEDULER_NAME;
    await this.schedulerQueue.add(
      jobId,
      { schedulerName, ...(force ? { force: true } : {}) },
      {
        jobId,
        attempts: 2,
        backoff: {
          type: "exponential",
          delay: 30_000,
        },
        removeOnComplete: 50,
        removeOnFail: 50,
      },
    );

    return { jobId };
  }

  async setSchedulerEnabled(
    schedulerName: string,
    enabled: boolean,
  ): Promise<SchedulerConfigDto & { removedSchedulers: number }> {
    const definition = SCHEDULER_DEFINITIONS.find(
      (entry) => entry.name === schedulerName,
    );
    if (!definition) {
      throw new BadRequestException(
        `Scheduler ${schedulerName} não é configurável`,
      );
    }

    const config = await this.prisma.schedulerConfig.upsert({
      where: { schedulerName },
      create: {
        schedulerName,
        patterns: definition.defaultPatterns,
        enabled,
      },
      update: { enabled },
    });

    const removedSchedulers = enabled
      ? 0
      : await this.removeSchedulerRepeatables(schedulerName);

    return {
      schedulerName: config.schedulerName,
      patterns: config.patterns,
      enabled: config.enabled,
      updatedAt: config.updatedAt,
      removedSchedulers,
    };
  }

  async clearQueuePendingJobs(
    queueName: string,
  ): Promise<{ removed: number; failedRemovals: number }> {
    this.assertQueueJobsMayBeRemoved(queueName);
    const queue = this.queueMap[queueName];
    if (!queue) {
      throw new BadRequestException(`Fila ${queueName} não encontrada`);
    }

    let removed = 0;
    let failedRemovals = 0;

    while (true) {
      const jobs = await queue.getJobs(
        [...CLEAR_QUEUE_JOB_TYPES],
        0,
        CLEAR_QUEUE_BATCH_SIZE - 1,
        true,
      );
      if (jobs.length === 0) break;

      let removedInBatch = 0;
      for (const job of jobs) {
        try {
          await job.remove();
          removed += 1;
          removedInBatch += 1;
        } catch {
          failedRemovals += 1;
        }
      }

      if (jobs.length < CLEAR_QUEUE_BATCH_SIZE || removedInBatch === 0) break;
    }

    return { removed, failedRemovals };
  }

  async updateQueueConfig(
    queueName: string,
    dto: UpdateQueueConfigDto,
  ): Promise<QueueConfigDto> {
    const CONFIGURABLE: SyncQueueName[] = [
      SYNC_QUEUES.SCHEDULER,
      SYNC_QUEUES.WEBHOOK_INGEST,
      SYNC_QUEUES.WEBHOOK_MERCADO_LIVRE_INGEST,
      SYNC_QUEUES.WEBHOOK_SHOPEE_INGEST,
      SYNC_QUEUES.WEBHOOK_PROMOTIONS_INGEST,
      SYNC_QUEUES.ORDERS_RECENT_RECONCILE,
      SYNC_QUEUES.ORDERS_AUDIT_RECONCILE,
      SYNC_QUEUES.ITEMS_RECONCILE,
      SYNC_QUEUES.VISITS_RECONCILE,
      SYNC_QUEUES.ITEM_VISITS_REFRESH,
      SYNC_QUEUES.PROMOTIONS_RECONCILE,
      SYNC_QUEUES.POST_PURCHASE_RECONCILE,
      SYNC_QUEUES.SHIPMENTS_RECONCILE,
      SYNC_QUEUES.PROMOTION_MUTATIONS,
      SYNC_QUEUES.ONBOARDING_CORE,
      SYNC_QUEUES.ONBOARDING_HISTORY_ADS,
      SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS,
      SYNC_QUEUES.ADS_RECONCILE,
      SYNC_QUEUES.ADS_AUDIT,
      SYNC_QUEUES.ADS_LIVE_COST_REFRESH,
      SYNC_QUEUES.SHOPEE_ADS_RECONCILE,
      SYNC_QUEUES.SHOPEE_ADS_AUDIT,
      SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH,
      SYNC_QUEUES.SHOPEE_ADS_BACKFILL,
      SYNC_QUEUES.POSITIONING_ANALYSIS,
      SYNC_QUEUES.SALES_DIGEST,
      SYNC_QUEUES.SALE_NOTIFICATIONS,
      SYNC_QUEUES.ADMIN_BROADCAST,
      SYNC_QUEUES.WEB_PUSH_DISPATCH,
    ];
    if (!(CONFIGURABLE as readonly string[]).includes(queueName)) {
      throw new BadRequestException(`Fila ${queueName} não é configurável`);
    }

    const typedQueueName = queueName as SyncQueueName;
    return this.prisma.queueConfig.upsert({
      where: { queueName },
      create: {
        queueName,
        concurrency:
          dto.concurrency ?? QUEUE_DEFAULT_CONCURRENCY[typedQueueName],
      },
      update: {
        ...(dto.concurrency !== undefined && { concurrency: dto.concurrency }),
      },
    });
  }

  private assertDateKey(value: string, field: string): void {
    const parsed = new Date(value + "T00:00:00.000Z");
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== value
    ) {
      throw new BadRequestException(
        `${field} deve estar no formato YYYY-MM-DD`,
      );
    }
  }

  private countInclusiveDays(dateFrom: string, dateTo: string): number {
    const [fromYear, fromMonth, fromDay] = dateFrom.split("-").map(Number);
    const [toYear, toMonth, toDay] = dateTo.split("-").map(Number);
    const from = Date.UTC(fromYear, fromMonth - 1, fromDay);
    const to = Date.UTC(toYear, toMonth - 1, toDay);
    return Math.floor((to - from) / 86_400_000) + 1;
  }

  private splitDateRange(
    dateFrom: string,
    dateTo: string,
    maxDays: number,
  ): Array<{ dateFrom: string; dateTo: string }> {
    const end = new Date(`${dateTo}T00:00:00.000Z`);
    const chunks: Array<{ dateFrom: string; dateTo: string }> = [];
    let cursor = new Date(`${dateFrom}T00:00:00.000Z`);
    while (cursor <= end) {
      const chunkEnd = new Date(
        Math.min(
          cursor.getTime() + (maxDays - 1) * 86_400_000,
          end.getTime(),
        ),
      );
      chunks.push({
        dateFrom: cursor.toISOString().slice(0, 10),
        dateTo: chunkEnd.toISOString().slice(0, 10),
      });
      cursor = new Date(chunkEnd.getTime() + 86_400_000);
    }
    return chunks;
  }

  private subtractUtcMonths(dayKey: string, months: number): string {
    const source = new Date(`${dayKey}T00:00:00.000Z`);
    const absoluteMonth =
      source.getUTCFullYear() * 12 + source.getUTCMonth() - months;
    const year = Math.floor(absoluteMonth / 12);
    const month = absoluteMonth - year * 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return new Date(
      Date.UTC(year, month, Math.min(source.getUTCDate(), lastDay)),
    )
      .toISOString()
      .slice(0, 10);
  }

  async updateSchedulerConfig(
    schedulerName: string,
    dto: UpdateSchedulerConfigDto,
  ): Promise<SchedulerConfigDto> {
    const definition = SCHEDULER_DEFINITIONS.find(
      (entry) => entry.name === schedulerName,
    );
    if (!definition) {
      throw new BadRequestException(
        `Scheduler ${schedulerName} não é configurável`,
      );
    }

    const patterns = (dto.patterns ?? [])
      .map((pattern) => pattern.trim())
      .filter((pattern) => pattern.length > 0);

    for (const pattern of patterns) {
      this.assertCronPattern(pattern);
    }

    return this.prisma.schedulerConfig.upsert({
      where: { schedulerName },
      create: { schedulerName, patterns },
      update: { patterns },
    });
  }

  private mapSchedulerExecution(
    execution: Awaited<
      ReturnType<SchedulerExecutionService["findRecent"]>
    >[number],
  ): AdminSchedulerExecutionDto {
    return {
      id: execution.id,
      schedulerName: execution.schedulerName,
      status: execution.status,
      jobId: execution.jobId,
      attempt: execution.attempt,
      jobsEnqueued: execution.jobsEnqueued,
      message: execution.message,
      workerInstanceId: execution.workerInstanceId,
      startedAt: execution.startedAt,
      finishedAt: execution.finishedAt,
      durationMs: execution.durationMs,
      metadata: execution.metadata,
    };
  }

  private mapSchedulerStatusRow(
    definition: SchedulerDefinition,
    enabled: boolean,
    schedulers: JobSchedulerJson<Record<string, unknown>>[],
    activeNames: Set<string>,
    latestExecutionByScheduler: Map<string, AdminSchedulerExecutionDto>,
    summaryByScheduler: Map<
      string,
      {
        total: number;
        completed: number;
        skipped: number;
        failed: number;
        running: number;
        jobsEnqueued: number;
      }
    >,
  ): AdminSchedulerStatusRowDto {
    const summary = summaryByScheduler.get(definition.name) ?? {
      total: 0,
      completed: 0,
      skipped: 0,
      failed: 0,
      running: 0,
      jobsEnqueued: 0,
    };
    const latestExecution =
      latestExecutionByScheduler.get(definition.name) ?? null;
    const isDirectCron = definition.executionMode === "cron";
    const patternsFromQueue = schedulers
      .map((scheduler) => scheduler.pattern)
      .filter((pattern): pattern is string => typeof pattern === "string")
      .sort((a, b) => a.localeCompare(b));
    const patterns =
      patternsFromQueue.length > 0
        ? patternsFromQueue
        : isDirectCron
          ? definition.defaultPatterns
          : [];
    const nextRunAtCandidates = schedulers
      .map((scheduler) =>
        typeof scheduler.next === "number" ? new Date(scheduler.next) : null,
      )
      .filter((date): date is Date => date instanceof Date);
    const nextRunAt =
      nextRunAtCandidates.length > 0
        ? nextRunAtCandidates.sort((a, b) => a.getTime() - b.getTime())[0]
        : null;
    const now = Date.now();
    const latestReferenceTs =
      latestExecution?.finishedAt?.getTime() ??
      latestExecution?.startedAt.getTime() ??
      null;
    const lateByMs =
      latestReferenceTs == null
        ? null
        : Math.max(
            0,
            now - latestReferenceTs - definition.expectedIntervalSeconds * 1000,
          );
    const runningForMs =
      latestExecution?.status === "running"
        ? Math.max(0, now - latestExecution.startedAt.getTime())
        : null;
    const isRunning =
      activeNames.has(definition.name) || latestExecution?.status === "running";
    const healthGraceSeconds = schedulerHealthGraceSeconds(definition);
    const healthStatus = computeSchedulerHealthStatus({
      enabled,
      schedulerPresent: isDirectCron || schedulers.length > 0,
      optionalWhenAbsent: definition.defaultPatterns.length === 0,
      isRunning,
      latestExecution,
      lateByMs,
      healthGraceMs: healthGraceSeconds * 1_000,
      failedRuns24h: summary.failed,
      runningForMs,
      maxRunningMs: Math.min(
        definition.expectedIntervalSeconds * 1_000,
        2 * 60 * 60 * 1_000,
      ),
    });

    return {
      schedulerName: definition.name,
      schedulerIds: schedulers
        .map((scheduler) => this.getSchedulerIdentifier(scheduler))
        .filter((schedulerId): schedulerId is string => schedulerId !== null),
      patterns,
      enabled,
      description: definition.description,
      owner: definition.owner,
      criticality: definition.criticality,
      expectedIntervalSeconds: definition.expectedIntervalSeconds,
      healthGraceSeconds,
      executionMode: definition.executionMode ?? "bullmq",
      nextRunAt,
      isRunning,
      healthStatus,
      lateByMs,
      last24h: summary,
      latestExecution,
    };
  }

  private mapSyncEvent(
    event: Awaited<ReturnType<SyncEventService["findForAdmin"]>>[number],
  ): AdminSyncEventRowDto {
    return {
      id: event.id,
      createdAt: event.createdAt,
      marketplaceAccountId: event.marketplaceAccountId,
      marketplace: event.marketplace,
      userId: event.userId,
      userEmail: event.marketplaceAccount?.user.email ?? null,
      sellerName: event.marketplaceAccount?.sellerName ?? null,
      source: event.source,
      queueName: event.queueName,
      eventType: event.eventType,
      phase: event.phase,
      status: event.status,
      jobId: event.jobId,
      attempt: event.attempt,
      message: event.message,
      metadata: event.metadata,
    };
  }

  private mapOperationalFailure(
    failure: Awaited<
      ReturnType<OperationalSyncFailureService["findForAdmin"]>
    >[number],
  ): AdminOperationalSyncFailureRowDto {
    return {
      id: failure.id,
      createdAt: failure.createdAt,
      updatedAt: failure.updatedAt,
      lastSeenAt: failure.lastSeenAt,
      marketplaceAccountId: failure.marketplaceAccountId,
      marketplace: failure.marketplace,
      userId: failure.userId,
      userEmail: failure.marketplaceAccount?.user.email ?? null,
      sellerName: failure.marketplaceAccount?.sellerName ?? null,
      source: failure.source,
      queueName: failure.queueName,
      phase: failure.phase,
      resourceType: failure.resourceType,
      resourceId: failure.resourceId,
      classification: failure.classification,
      status: failure.status,
      retryable: failure.retryable,
      isSystemic: failure.isSystemic,
      attemptCount: failure.attemptCount,
      jobId: failure.jobId,
      lastErrorCode: failure.lastErrorCode,
      lastErrorMessage: failure.lastErrorMessage,
      metadata: failure.metadata,
    };
  }

  private matchesSchedulerDefinition(
    schedulerName: string,
    scheduler: JobSchedulerJson<Record<string, unknown>>,
  ): boolean {
    const identifier = this.getSchedulerIdentifier(scheduler);
    if (!identifier) return false;

    if (schedulerName === "scheduler.ads.refresh") {
      return (
        identifier === "scheduler.ads.refresh.noon" ||
        identifier === "scheduler.ads.refresh.afternoon" ||
        identifier === schedulerName ||
        identifier.startsWith(`${schedulerName}::`)
      );
    }

    return (
      identifier === schedulerName ||
      identifier.startsWith(`${schedulerName}::`)
    );
  }

  private async removeSchedulerRepeatables(
    schedulerName: string,
  ): Promise<number> {
    const schedulers = await this.schedulerQueue.getJobSchedulers(0, 200, true);
    let removed = 0;

    for (const scheduler of schedulers) {
      if (!this.matchesSchedulerDefinition(schedulerName, scheduler)) continue;
      const schedulerId = this.getSchedulerIdentifier(scheduler);
      if (!schedulerId) continue;

      await this.schedulerQueue.removeJobScheduler(schedulerId);
      removed += 1;
    }

    return removed;
  }

  private getSchedulerIdentifier(
    scheduler: JobSchedulerJson<Record<string, unknown>>,
  ): string | null {
    const candidates = [scheduler.id, scheduler.key, scheduler.name];
    for (const candidate of candidates) {
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        return candidate;
      }
    }
    return null;
  }

  private assertCronPattern(pattern: string): void {
    const parts = pattern.trim().split(/\s+/);
    if (parts.length !== 5) {
      throw new BadRequestException(
        `Cron inválido "${pattern}". Use 5 campos no formato minute hour day month weekday`,
      );
    }
  }

  private mapBaseQueueJob(queueName: string, job: Job) {
    const data = job.data as Record<string, unknown>;
    return {
      id: String(job.id),
      queueName,
      source: this.inferJobSource(queueName),
      phase: this.inferJobPhase(queueName, data),
      marketplaceAccountId: this.extractMarketplaceAccountId(data),
      userId: this.extractUserId(data),
      attemptsMade: job.attemptsMade,
      createdAt: job.timestamp,
      startedAt: job.processedOn ?? null,
      finishedAt: job.finishedOn ?? null,
      durationMs:
        job.processedOn && job.finishedOn
          ? job.finishedOn - job.processedOn
          : null,
      delayMs: job.delay,
      failedReason: job.failedReason ?? null,
      parentContext: this.inferParentContext(queueName, job),
      correlationKey: this.buildCorrelationKey(queueName, job),
      data,
      timestamp: job.timestamp,
      processedOn: job.processedOn ?? null,
    };
  }

  private mapActiveQueueJob(queueName: string, job: Job) {
    return {
      ...this.mapBaseQueueJob(queueName, job),
      status: "active" as const,
    };
  }

  private mapDelayedQueueJob(queueName: string, job: Job) {
    return {
      ...this.mapBaseQueueJob(queueName, job),
      status: "delayed" as const,
      delay: job.delay,
      runAt: job.timestamp + job.delay,
    };
  }

  private extractMarketplaceAccountId(
    data: Record<string, unknown>,
  ): string | null {
    const value = data.marketplaceAccountId;
    return typeof value === "string" ? value : null;
  }

  private extractUserId(data: Record<string, unknown>): string | null {
    const value = data.userId;
    return typeof value === "string" ? value : null;
  }

  private inferJobSource(queueName: string): string {
    if (queueName === SYNC_QUEUES.SCHEDULER) return "scheduler";
    if (WEBHOOK_QUEUE_NAMES.has(queueName)) return "webhook";
    if (queueName === SYNC_QUEUES.ORDERS_RECENT_RECONCILE)
      return "orders_recent_reconcile";
    if (queueName === SYNC_QUEUES.ORDERS_AUDIT_RECONCILE)
      return "orders_audit_reconcile";
    if (queueName === SYNC_QUEUES.ITEMS_RECONCILE) return "items_refresh";
    if (queueName === SYNC_QUEUES.VISITS_RECONCILE) return "visits_reconcile";
    if (queueName === SYNC_QUEUES.ITEM_VISITS_REFRESH)
      return "item_visits_refresh";
    if (queueName === SYNC_QUEUES.PROMOTIONS_RECONCILE)
      return "promotions_refresh";
    if (queueName === SYNC_QUEUES.POST_PURCHASE_RECONCILE)
      return "post_purchase_reconcile";
    if (queueName === SYNC_QUEUES.SHIPMENTS_RECONCILE)
      return "shipping_cost_monitoring";
    if (queueName === SYNC_QUEUES.PROMOTION_MUTATIONS)
      return "promotion_mutation";
    if (queueName === SYNC_QUEUES.ADS_RECONCILE) return "ads_refresh";
    if (queueName === SYNC_QUEUES.ADS_AUDIT) return "ads_audit";
    if (queueName === SYNC_QUEUES.ADS_LIVE_COST_REFRESH) return "ads_live_cost";
    if (queueName === SYNC_QUEUES.SHOPEE_ADS_RECONCILE)
      return "shopee_ads_reconcile";
    if (queueName === SYNC_QUEUES.SHOPEE_ADS_AUDIT)
      return "shopee_ads_audit";
    if (queueName === SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH)
      return "shopee_ads_live_cost";
    if (queueName === SYNC_QUEUES.SHOPEE_ADS_BACKFILL)
      return "shopee_ads_backfill";
    if (queueName === SYNC_QUEUES.POSITIONING_ANALYSIS)
      return "positioning_analysis";
    if (queueName === SYNC_QUEUES.SALES_DIGEST) return "sales_digest";
    if (queueName === SYNC_QUEUES.SALE_NOTIFICATIONS) return "sale_push";
    if (queueName === SYNC_QUEUES.ADMIN_BROADCAST) return "admin_broadcast";
    if (queueName === SYNC_QUEUES.WEB_PUSH_DISPATCH) return "web_push";
    if (queueName === SYNC_QUEUES.ONBOARDING_HISTORY_ADS) return "ads_backfill";
    if (queueName === SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS)
      return "shipments_history";
    return "onboarding";
  }

  private inferJobPhase(
    queueName: string,
    data: Record<string, unknown>,
  ): string | null {
    const explicitPhase = data.phase;
    if (typeof explicitPhase === "string") return explicitPhase;
    if (queueName === SYNC_QUEUES.ORDERS_RECENT_RECONCILE)
      return "recent_orders";
    if (queueName === SYNC_QUEUES.ORDERS_AUDIT_RECONCILE) return "audit_orders";
    if (queueName === SYNC_QUEUES.ITEMS_RECONCILE) return "recent_items";
    if (queueName === SYNC_QUEUES.VISITS_RECONCILE) return "visits_reconcile";
    if (queueName === SYNC_QUEUES.ITEM_VISITS_REFRESH)
      return "item_visits_refresh";
    if (queueName === SYNC_QUEUES.PROMOTIONS_RECONCILE)
      return "recent_promotions";
    if (queueName === SYNC_QUEUES.POST_PURCHASE_RECONCILE)
      return "post_purchase_reconcile";
    if (queueName === SYNC_QUEUES.SHIPMENTS_RECONCILE)
      return "shipping_cost_monitoring";
    if (queueName === SYNC_QUEUES.PROMOTION_MUTATIONS)
      return "promotion_mutation";
    if (queueName === SYNC_QUEUES.ADS_RECONCILE) return "recent_ads";
    if (queueName === SYNC_QUEUES.ADS_AUDIT) return "ads_audit";
    if (queueName === SYNC_QUEUES.ADS_LIVE_COST_REFRESH)
      return "live_cost_refresh";
    if (queueName === SYNC_QUEUES.SHOPEE_ADS_RECONCILE)
      return "shopee_ads_reconcile";
    if (queueName === SYNC_QUEUES.SHOPEE_ADS_AUDIT)
      return "shopee_ads_audit";
    if (queueName === SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH)
      return "shopee_ads_live_cost";
    if (queueName === SYNC_QUEUES.SHOPEE_ADS_BACKFILL)
      return "shopee_ads_backfill";
    if (queueName === SYNC_QUEUES.POSITIONING_ANALYSIS)
      return "positioning_worker";
    if (queueName === SYNC_QUEUES.SALES_DIGEST) return "sales_digest";
    if (queueName === SYNC_QUEUES.SALE_NOTIFICATIONS) return "sale_push";
    if (queueName === SYNC_QUEUES.ADMIN_BROADCAST) return "admin_broadcast";
    if (queueName === SYNC_QUEUES.WEB_PUSH_DISPATCH) return "web_push";
    if (queueName === SYNC_QUEUES.ONBOARDING_HISTORY_ADS) return "ads_history";
    if (queueName === SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS)
      return "shipments_history";
    if (queueName === SYNC_QUEUES.SCHEDULER) return "scheduler";
    if (WEBHOOK_QUEUE_NAMES.has(queueName)) return "webhook_ingest";
    return "onboarding";
  }

  private inferParentContext(queueName: string, job: Job): string | null {
    if (queueName === SYNC_QUEUES.SCHEDULER || job.repeatJobKey) {
      return "agendado pelo scheduler";
    }
    if (WEBHOOK_QUEUE_NAMES.has(queueName)) {
      return "enfileirado por webhook";
    }
    if (queueName === SYNC_QUEUES.SALES_DIGEST) {
      return "enfileirado pelo scheduler de resumo";
    }
    if (queueName === SYNC_QUEUES.SALE_NOTIFICATIONS) {
      return "enfileirado pelo sync recente de pedidos";
    }
    if (queueName === SYNC_QUEUES.ADMIN_BROADCAST) {
      return "enfileirado por admin";
    }
    if (queueName === SYNC_QUEUES.WEB_PUSH_DISPATCH) {
      return "outbox de notificação";
    }
    if (queueName === SYNC_QUEUES.PROMOTION_MUTATIONS) {
      return "ação do usuário";
    }
    if (queueName === SYNC_QUEUES.POSITIONING_ANALYSIS) {
      return "análise iniciada pelo usuário";
    }
    if (
      queueName === SYNC_QUEUES.ONBOARDING_HISTORY_ADS ||
      queueName === SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS
    ) {
      return "continuação histórica";
    }

    const data = job.data as Record<string, unknown>;
    if (
      typeof data.rateLimitRetries === "number" &&
      data.rateLimitRetries > 0
    ) {
      return "rate-limit retry";
    }
    return null;
  }

  private buildCorrelationKey(queueName: string, job: Job): string {
    const data = job.data as Record<string, unknown>;
    const marketplaceAccountId = this.extractMarketplaceAccountId(data);
    if (marketplaceAccountId) {
      return `${queueName}:${marketplaceAccountId}`;
    }
    const externalUserId = data.externalUserId;
    if (typeof externalUserId === "string") {
      return `${queueName}:${externalUserId}`;
    }
    return `${queueName}:${String(job.id)}`;
  }

  private assertQueueJobsMayBeRemoved(queueName: string): void {
    if (!mayRemoveAdminQueueJobs(queueName)) {
      throw new BadRequestException(
        "A fila de auditoria não permite remoção manual; use retry para eventos com falha",
      );
    }
  }
}

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name]?.trim() ?? "", 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

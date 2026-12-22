import { Injectable, Logger } from "@nestjs/common";
import { subDays } from "date-fns";
import {
  AdsSnapshotRepository,
  AuditEventService,
  MarketplaceAccountService,
  MarketplaceAuditLogService,
  McpAuditService,
  NotificationService,
  PrivacyAuditService,
  RevenueAwardsService,
  SalesDigestReportRepository,
  SnapshotRepository,
  SchedulerExecutionService,
  SyncEventService,
  TokenHealthService,
  WorkerHeartbeatService,
  WorkerJobExecutionService,
  WebPushRepository,
} from "@orbmetrics/core";
import { SchedulerRunResult } from "../sync-job.types";

@Injectable()
export class MaintenanceScheduler {
  private readonly logger = new Logger(MaintenanceScheduler.name);

  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly marketplaceAuditLogService: MarketplaceAuditLogService,
    private readonly privacyAuditService: PrivacyAuditService,
    private readonly auditEventService: AuditEventService,
    private readonly syncEventService: SyncEventService,
    private readonly schedulerExecutionService: SchedulerExecutionService,
    private readonly workerJobExecutionService: WorkerJobExecutionService,
    private readonly workerHeartbeatService: WorkerHeartbeatService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly revenueAwardsService: RevenueAwardsService,
    private readonly webPushRepository: WebPushRepository,
    private readonly notificationService: NotificationService,
    private readonly salesDigestReportRepository: SalesDigestReportRepository,
    private readonly mcpAuditService: McpAuditService,
  ) {}

  async scheduleTokenRefresh(): Promise<SchedulerRunResult> {
    const summary = await this.tokenHealthService.proactiveRefreshExpiringSoon(3);
    return {
      status: "completed",
      jobsEnqueued: 0,
      metadata: summary,
      message: `eligible=${summary.eligible} refreshed=${summary.refreshed} invalidated=${summary.invalidated} failed=${summary.failed}`,
    };
  }

  async runAnalyticsCompaction(): Promise<SchedulerRunResult> {
    this.logger.log("[maintenance-scheduler] iniciando compactação de snapshots");

    const ninetyDaysAgo = subDays(new Date(), 90);
    const oneYearAgo = subDays(new Date(), 365);
    const threeYearsAgo = subDays(new Date(), 1095);
    const rangeStart = subDays(new Date(), 1095);

    try {
      await this.snapshotRepository.migrateDailyToWeekly(
        rangeStart,
        ninetyDaysAgo,
      );
      this.logger.log("Compactação: diário → semanal concluída");

      await this.snapshotRepository.migrateWeeklyToMonthly(
        rangeStart,
        oneYearAgo,
      );
      this.logger.log("Compactação: semanal → mensal concluída");

      await this.snapshotRepository.deleteMonthlyOlderThan(threeYearsAgo);
      this.logger.log("Compactação: limpeza de mensais antigos concluída");

      await this.adsSnapshotRepository.deleteOlderThan(ninetyDaysAgo);
      this.logger.log(
        "Compactação: limpeza de DailyAdSnapshots antigos concluída",
      );
      const deletedAdsAuditRuns =
        await this.adsSnapshotRepository.deleteAbandonedAuditRuns(
          subDays(new Date(), 30),
          500,
        );
      this.logger.log(
        `Compactação: ${deletedAdsAuditRuns} runs antigos de auditoria de Ads removidos`,
      );

      const awardsSummary = await this.revenueAwardsService.recomputeForAllActive();
      this.logger.log(
        `Compactação: aggregates de plaquinhas atualizados users=${awardsSummary.usersProcessed} accounts=${awardsSummary.accountsProcessed}`,
      );
      return {
        status: "completed",
        jobsEnqueued: 0,
        metadata: {
          rangeStart: rangeStart.toISOString(),
          ninetyDaysAgo: ninetyDaysAgo.toISOString(),
          oneYearAgo: oneYearAgo.toISOString(),
          threeYearsAgo: threeYearsAgo.toISOString(),
          awardsUsersProcessed: awardsSummary.usersProcessed,
          awardsAccountsProcessed: awardsSummary.accountsProcessed,
          deletedAdsAuditRuns,
        },
      };
    } catch (err) {
      this.logger.error("Erro na compactação de snapshots", err);
      throw err;
    }
  }

  async refreshReputation(): Promise<SchedulerRunResult> {
    this.logger.log("[maintenance-scheduler] iniciando refresh de reputação");

    const result = await this.marketplaceAccountService.refreshReputationForAllActive();

    this.logger.log(
      `[maintenance-scheduler] reputação concluída refreshed=${result.refreshed} failed=${result.failed}`,
    );

    return {
      status: "completed",
      jobsEnqueued: 0,
      message: `refreshed=${result.refreshed} failed=${result.failed}`,
      metadata: result,
    };
  }

  async refreshRevenueAwards(): Promise<SchedulerRunResult> {
    this.logger.log("[maintenance-scheduler] iniciando refresh de awards de faturamento");

    const result = await this.revenueAwardsService.recomputeForAllActive();

    this.logger.log(
      `[maintenance-scheduler] awards concluídos users=${result.usersProcessed} accounts=${result.accountsProcessed}`,
    );

    return {
      status: "completed",
      jobsEnqueued: 0,
      message: `users=${result.usersProcessed} accounts=${result.accountsProcessed}`,
      metadata: {
        usersProcessed: result.usersProcessed,
        accountsProcessed: result.accountsProcessed,
      },
    };
  }

  async cleanupAuditLogs(): Promise<SchedulerRunResult> {
    this.logger.log("[maintenance-scheduler] iniciando limpeza de logs técnicos expirados");
    const batchSize = readPositiveIntegerEnv(
      "OBSERVABILITY_PURGE_BATCH_SIZE",
      500,
    );
    const maxBatches = readPositiveIntegerEnv(
      "OBSERVABILITY_PURGE_MAX_BATCHES",
      10,
    );

    // Retenções rodam em sequência para evitar oito loops de delete disputando
    // I/O e locks ao mesmo tempo quando houver backlog após um período offline.
    const auditSummary = await this.marketplaceAuditLogService.purgeExpiredLogs(
      batchSize,
      maxBatches,
    );
    const privacySummary = await this.privacyAuditService.purgeExpiredRequests(
      batchSize,
      maxBatches,
    );
    const cookieConsentSummary =
      await this.privacyAuditService.purgeExpiredCookieConsentData(
        batchSize,
        maxBatches,
      );
    const adminAuditSummary = await this.auditEventService.purgeExpired(
      batchSize,
      maxBatches,
    );
    const syncEventSummary = await this.syncEventService.purgeExpired(
      batchSize,
      maxBatches,
    );
    const schedulerExecutionSummary =
      await this.schedulerExecutionService.purgeExpired(batchSize, maxBatches);
    const jobExecutionSummary =
      await this.workerJobExecutionService.purgeExpired(batchSize, maxBatches);
    const heartbeatSummary = await this.workerHeartbeatService.purgeExpired(
      batchSize,
      maxBatches,
    );
    let webPushDispatchesDeleted = 0;
    let webPushPurgeLimitReached = false;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const deleted = await this.webPushRepository.purgeExpired(
        subDays(new Date(), 29),
        batchSize,
      );
      webPushDispatchesDeleted += deleted;
      if (deleted < batchSize) break;
      webPushPurgeLimitReached ||= batch === maxBatches - 1;
    }
    let webPushSubscriptionsDeleted = 0;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const deleted =
        await this.webPushRepository.purgeInactiveSubscriptions(
          subDays(new Date(), 30),
          batchSize,
        );
      webPushSubscriptionsDeleted += deleted;
      if (deleted < batchSize) break;
      webPushPurgeLimitReached ||= batch === maxBatches - 1;
    }
    let pwaInstallationsDeleted = 0;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const deleted = await this.webPushRepository.purgeStaleInstallations(
        subDays(new Date(), 90),
        batchSize,
      );
      pwaInstallationsDeleted += deleted;
      if (deleted < batchSize) break;
      webPushPurgeLimitReached ||= batch === maxBatches - 1;
    }
    let hiddenNotificationsDeleted = 0;
    let hiddenNotificationPurgeLimitReached = false;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const deleted = await this.notificationService.purgeExpiredHidden(
        new Date(),
        batchSize,
      );
      hiddenNotificationsDeleted += deleted;
      if (deleted < batchSize) break;
      hiddenNotificationPurgeLimitReached = batch === maxBatches - 1;
    }
    let salesDigestReportsDeleted = 0;
    let salesDigestReportPurgeLimitReached = false;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const deleted = await this.salesDigestReportRepository.purgeExpired(
        new Date(),
        batchSize,
      );
      salesDigestReportsDeleted += deleted;
      if (deleted < batchSize) break;
      salesDigestReportPurgeLimitReached = batch === maxBatches - 1;
    }

    const mcpAuditSummary = await this.mcpAuditService.purgeExpired(batchSize, maxBatches);

    const summary = {
      ...auditSummary,
      ...privacySummary,
      ...cookieConsentSummary,
      ...adminAuditSummary,
      ...syncEventSummary,
      ...schedulerExecutionSummary,
      ...jobExecutionSummary,
      ...heartbeatSummary,
      ...mcpAuditSummary,
      webPushDispatchesDeleted,
      webPushSubscriptionsDeleted,
      pwaInstallationsDeleted,
      hiddenNotificationsDeleted,
      salesDigestReportsDeleted,
      webPushPurgeLimitReached,
      hiddenNotificationPurgeLimitReached,
      salesDigestReportPurgeLimitReached,
    };

    this.logger.log(
      `[maintenance-scheduler] limpeza concluída webhook=${summary.webhookLogsDeleted} api=${summary.apiExchangeLogsDeleted} audit=${summary.auditEventsDeleted} sync=${summary.syncEventsDeleted} jobs=${summary.jobExecutionsDeleted} schedulers=${summary.schedulerExecutionsDeleted} heartbeats=${summary.workerHeartbeatsDeleted} privacy=${summary.privacyRequestsDeleted} webPush=${summary.webPushDispatchesDeleted} pushSubscriptions=${summary.webPushSubscriptionsDeleted} pwaInstallations=${summary.pwaInstallationsDeleted} hiddenNotifications=${summary.hiddenNotificationsDeleted} salesDigestReports=${summary.salesDigestReportsDeleted}`,
    );
    if (
      summary.marketplaceAuditPurgeLimitReached ||
      summary.privacyRequestPurgeLimitReached ||
      summary.cookieConsentPurgeLimitReached ||
      summary.auditPurgeLimitReached ||
      summary.syncPurgeLimitReached ||
      summary.schedulerPurgeLimitReached ||
      summary.jobPurgeLimitReached ||
      summary.heartbeatPurgeLimitReached ||
      summary.webPushPurgeLimitReached ||
      summary.hiddenNotificationPurgeLimitReached ||
      summary.salesDigestReportPurgeLimitReached ||
      summary.mcpAuditPurgeLimitReached
    ) {
      this.logger.warn(
        "[maintenance-scheduler] limite de lotes atingido; backlog continuará na próxima execução",
      );
    }

    return {
      status: "completed",
      jobsEnqueued: 0,
      message:
        `webhookDeleted=${summary.webhookLogsDeleted} apiDeleted=${summary.apiExchangeLogsDeleted} auditDeleted=${summary.auditEventsDeleted} syncDeleted=${summary.syncEventsDeleted} jobsDeleted=${summary.jobExecutionsDeleted} schedulersDeleted=${summary.schedulerExecutionsDeleted} heartbeatsDeleted=${summary.workerHeartbeatsDeleted} privacyDeleted=${summary.privacyRequestsDeleted} webPushDeleted=${summary.webPushDispatchesDeleted} pushSubscriptionsDeleted=${summary.webPushSubscriptionsDeleted} pwaInstallationsDeleted=${summary.pwaInstallationsDeleted} hiddenNotificationsDeleted=${summary.hiddenNotificationsDeleted} salesDigestReportsDeleted=${summary.salesDigestReportsDeleted}`,
      metadata: summary,
    };
  }

  async backfillObservabilityRetention(): Promise<SchedulerRunResult> {
    const batchSize = readPositiveIntegerEnv(
      "OBSERVABILITY_BACKFILL_BATCH_SIZE",
      2_000,
    );
    const maxBatches = readPositiveIntegerEnv(
      "OBSERVABILITY_BACKFILL_MAX_BATCHES",
      5,
    );
    const syncSummary = await this.syncEventService.backfillExpiration(
      batchSize,
      maxBatches,
    );
    const schedulerSummary =
      await this.schedulerExecutionService.backfillExpiration(
        batchSize,
        maxBatches,
      );
    const summary = { ...syncSummary, ...schedulerSummary };

    if (
      summary.syncEventsBackfilled > 0 ||
      summary.schedulerExecutionsBackfilled > 0
    ) {
      this.logger.log(
        `[maintenance-scheduler] backfill de retenção sync=${summary.syncEventsBackfilled} schedulers=${summary.schedulerExecutionsBackfilled} syncLimit=${summary.syncBackfillLimitReached} schedulerLimit=${summary.schedulerBackfillLimitReached}`,
      );
    }

    return {
      status: "completed",
      jobsEnqueued: 0,
      message:
        `syncBackfilled=${summary.syncEventsBackfilled} schedulerBackfilled=${summary.schedulerExecutionsBackfilled}`,
      metadata: summary,
    };
  }
}

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name]?.trim() ?? "", 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

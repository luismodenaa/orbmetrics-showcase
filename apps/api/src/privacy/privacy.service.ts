import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import JSZip = require("jszip");
import type { Prisma } from "@prisma/client";
import type { Job, Queue } from "bullmq";
import {
  CacheService,
  PrivacyAuditService,
  type PrivacyRequestCompletion,
  STORAGE_SERVICE,
  SYNC_QUEUES,
  adsLiveCostCurrentKey,
  adsLiveCostHistoryKey,
  adsLiveCostSourceDateKey,
  AuthChallengeService,
  NotificationService,
  type IStorageService,
} from "@orbmetrics/core";
import {
  ACCOUNT_DELETION_CONFIRMATION,
  DeleteAccountDto,
} from "./dto/delete-account.dto";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";
import { PrivacyDeletionScope, PrivacyRepository } from "./privacy.repository";
import {
  PRIVACY_EXPORT_SCHEMA_VERSION,
  buildPrivacyExportBundle,
  type PrivacyExportSchemaVersion,
} from "./privacy-export.mapper";

const QUEUE_JOB_TYPES = [
  "waiting",
  "delayed",
  "prioritized",
  "failed",
  "completed",
] as const;
const QUEUE_SCAN_PAGE_SIZE = 1_000;

export interface DeleteAccountContext {
  authPurpose?: "user_access" | "admin_access" | "support_access";
  requestIp?: string | null;
  userAgent?: string | null;
}

type PortableDataBundle = NonNullable<
  Awaited<ReturnType<PrivacyRepository["getPortableData"]>>
>;

export interface PortableDataExport {
  schemaVersion: PrivacyExportSchemaVersion;
  generatedAt: string;
  fileName: string;
  contentType: "application/zip";
  privacyRequest: PrivacyRequestCompletion;
  body: Buffer;
}

@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(
    private readonly privacyRepository: PrivacyRepository,
    private readonly privacyAuditService: PrivacyAuditService,
    private readonly cacheService: CacheService,
    private readonly authChallengeService: AuthChallengeService,
    private readonly notificationService: NotificationService,
    @Inject(STORAGE_SERVICE) private readonly storageService: IStorageService,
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
    private readonly promotionsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.PROMOTION_MUTATIONS)
    private readonly promotionMutationsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_CORE)
    private readonly onboardingQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_ADS)
    private readonly adsBackfillQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ONBOARDING_HISTORY_SHIPMENTS)
    private readonly shipmentsQueue: Queue,
    @InjectQueue(SYNC_QUEUES.SHIPMENTS_RECONCILE)
    private readonly shipmentsReconcileQueue: Queue,
    @InjectQueue(SYNC_QUEUES.ADS_RECONCILE)
    private readonly adsQueue: Queue,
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
    private readonly posthogService: PosthogService,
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

  async requestAccountDeletionConfirmation(userId: string): Promise<void> {
    const identity = await this.privacyRepository.getUserIdentity(userId);
    if (!identity) throw new NotFoundException("Usuário não encontrado");

    const code = await this.authChallengeService.createChallenge(
      userId,
      "ACCOUNT_DELETION",
    );
    await this.notificationService.sendSensitiveEmailStrict(
      identity.email,
      "Confirme a exclusão da conta — OrbMetrics",
      this.buildAccountDeletionEmail(identity.name, code),
    );
  }

  async deleteOwnAccount(
    userId: string,
    dto: DeleteAccountDto,
    context: DeleteAccountContext = {},
  ): Promise<PrivacyRequestCompletion> {
    if (dto.confirmation !== ACCOUNT_DELETION_CONFIRMATION) {
      throw new BadRequestException("Confirmação inválida");
    }

    const scope = await this.privacyRepository.getDeletionScope(userId);
    if (!scope) {
      throw new NotFoundException("Usuário não encontrado");
    }

    await this.authChallengeService.verifyChallenge(
      userId,
      "ACCOUNT_DELETION",
      dto.code,
    );

    const auditMetadata = this.buildDeletionAuditMetadata(scope);
    const auditReceipt =
      await this.privacyAuditService.recordAccountDeletionRequest({
        userId,
        email: scope.user.email,
        requestIp: context.requestIp,
        userAgent: context.userAgent,
        confirmation: dto.confirmation,
        metadata: auditMetadata,
      });

    try {
      await this.runBestEffort("limpeza inicial de filas", () =>
        this.purgeQueues(userId, scope),
      );
      await this.deleteStorageFiles(scope.supportAttachmentKeys);
      await this.runBestEffort("limpeza inicial de cache", () =>
        this.purgeCaches(userId, scope),
      );

      const completedAt = new Date();
      await this.privacyRepository.deleteUserData(userId, scope, {
        privacyRequestId: auditReceipt.id,
        completedAt,
        metadata: auditMetadata,
      });

      await this.runBestEffort("limpeza final de filas", () =>
        this.purgeQueues(userId, scope),
      );
      await this.runBestEffort("limpeza final de cache", () =>
        this.purgeCaches(userId, scope),
      );

      this.logger.log(
        `Conta ${userId} excluída: receipt=${auditReceipt.receiptCode} accounts=${scope.marketplaceAccountIds.length} attachments=${scope.supportAttachmentKeys.length}`,
      );

      this.posthogService.capture({
        distinctId: userId,
        event: POSTHOG_API_EVENTS.accountDeleted,
        properties: {
          marketplace_account_count: scope.marketplaceAccountIds.length,
        },
      });

      return {
        receiptCode: auditReceipt.receiptCode,
        requestedAt: auditReceipt.requestedAt,
        completedAt,
        retentionUntil: auditReceipt.retentionUntil,
      };
    } catch (error) {
      await this.privacyAuditService.markFailedSafe(
        auditReceipt.id,
        error,
        auditMetadata,
      );
      throw error;
    }
  }

  async exportOwnData(
    userId: string,
    context: DeleteAccountContext = {},
  ): Promise<PortableDataExport> {
    if (context.authPurpose === "support_access") {
      throw new ForbiddenException(
        "Modo suporte não pode exportar dados pessoais",
      );
    }
    const identity = await this.privacyRepository.getUserIdentity(userId);
    if (!identity) {
      throw new NotFoundException("Usuário não encontrado");
    }

    const initialMetadata = {
      version: 1,
      requestType: "data_export",
    } satisfies Prisma.InputJsonObject;
    const auditReceipt = await this.privacyAuditService.recordDataExportRequest(
      {
        userId,
        email: identity.email,
        requestIp: context.requestIp,
        userAgent: context.userAgent,
        metadata: initialMetadata,
      },
    );

    try {
      const data = await this.privacyRepository.getPortableData(userId);
      if (!data) {
        throw new NotFoundException("Usuário não encontrado");
      }

      const generatedAt = new Date();
      const metadata = this.buildExportAuditMetadata(data);
      const completedAt = new Date();
      const privacyRequest: PrivacyRequestCompletion = {
        receiptCode: auditReceipt.receiptCode,
        requestedAt: auditReceipt.requestedAt,
        completedAt,
        retentionUntil: auditReceipt.retentionUntil,
      };
      await this.privacyAuditService.assertCanComplete(auditReceipt.id);
      const body = await this.buildPortableDataArchive({
        data,
        generatedAt: generatedAt.toISOString(),
        privacyRequest,
      });
      await this.privacyAuditService.markCompleted(
        auditReceipt.id,
        metadata,
        completedAt,
      );

      this.posthogService.capture({
        distinctId: userId,
        event: POSTHOG_API_EVENTS.dataExportRequested,
      });

      return {
        schemaVersion: PRIVACY_EXPORT_SCHEMA_VERSION,
        generatedAt: generatedAt.toISOString(),
        fileName: this.buildExportFileName(generatedAt),
        contentType: "application/zip",
        privacyRequest,
        body,
      };
    } catch (error) {
      await this.privacyAuditService.markFailedSafe(
        auditReceipt.id,
        error,
        initialMetadata,
      );
      throw error;
    }
  }

  private buildDeletionAuditMetadata(
    scope: PrivacyDeletionScope,
  ): Prisma.InputJsonObject {
    const marketplaceCounts = scope.marketplaceAccounts.reduce<
      Record<string, number>
    >((acc, account) => {
      acc[account.marketplace] = (acc[account.marketplace] ?? 0) + 1;
      return acc;
    }, {});

    return {
      version: 1,
      requestType: "account_deletion",
      marketplaceAccountCount: scope.marketplaceAccountIds.length,
      marketplaceCounts: marketplaceCounts as Prisma.InputJsonObject,
      externalUserCount: scope.externalUserIds.length,
      advertiserCount: scope.advertiserIds.length,
      orderCacheKeyCount: scope.orderExternalIds.length,
      supportAttachmentCount: scope.supportAttachmentKeys.length,
    };
  }

  private buildExportAuditMetadata(
    data: PortableDataBundle,
  ): Prisma.InputJsonObject {
    return {
      version: 2,
      requestType: "data_export",
      archiveFormat: "zip",
      archiveSchemaVersion: PRIVACY_EXPORT_SCHEMA_VERSION,
      publicSchema: true,
      marketplaceAccountCount: data.marketplaces.accounts.length,
      orderCount: data.orders.length,
      itemCount: data.catalog.items.length,
      promotionCount: data.promotions.length,
      supportTicketCount: data.support.tickets.length,
      financialEntryCount: data.financial.entries.length,
      notificationCount: data.notifications.length,
      syncEventCount: data.operational.syncEvents.length,
      syncFailureCount: data.operational.syncFailures.length,
    };
  }

  private buildExportFileName(date: Date): string {
    const timestamp = date.toISOString().replace(/[:.]/g, "-");
    return `orbmetrics-data-export-${timestamp}.zip`;
  }

  private async buildPortableDataArchive(input: {
    data: PortableDataBundle;
    generatedAt: string;
    privacyRequest: PrivacyRequestCompletion;
  }): Promise<Buffer> {
    const zip = new JSZip();
    const { manifest, files } = buildPrivacyExportBundle(input);
    zip.file("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);
    for (const file of files) {
      zip.file(file.path, `${JSON.stringify(file.payload, null, 2)}\n`);
    }

    return zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    });
  }

  private async deleteStorageFiles(keys: string[]): Promise<void> {
    const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
    for (const key of uniqueKeys) {
      await this.storageService.deleteFile(key);
    }
  }

  private async purgeCaches(
    userId: string,
    scope: PrivacyDeletionScope,
  ): Promise<void> {
    await this.cacheService.del(`dashboard:${userId}`);
    await this.cacheService.delPattern(`dashboard:${userId}:*`);
    await this.cacheService.delPattern(`dashboard:heatmap:${userId}:*`);
    await this.cacheService.delPattern(`ads:${userId}:*`);
    await this.cacheService.delPattern(`orders-stats:${userId}:*`);
    await this.cacheService.delPattern(`positioning:${userId}:*`);
    await this.cacheService.delPattern(`idempotency:${userId}:*`);

    for (const accountId of scope.marketplaceAccountIds) {
      await this.cacheService.del(
        `ml:search-site:${accountId}`,
        adsLiveCostCurrentKey(accountId),
        adsLiveCostHistoryKey(accountId),
        adsLiveCostSourceDateKey(accountId),
        `sync:lease:historical:${accountId}`,
      );
      await this.cacheService.delPattern(
        `ads-live-cost:current:${accountId}:*`,
      );
      await this.cacheService.delPattern(
        `ads-live-cost:history:${accountId}:*`,
      );
      await this.cacheService.delPattern(`ads-read:shopee:${accountId}:*`);
      await this.cacheService.del(`shopee_ads_rl:shop:${accountId}`);
      await this.cacheService.delPattern(
        `shopee_ads_rl:endpoint:${accountId}:*`,
      );
      await this.cacheService.delPattern(`ml_rl:${accountId}:*`);
      await this.cacheService.delPattern(`ml_rl:${accountId}:items_family:*`);
    }

    for (const advertiserId of scope.advertiserIds) {
      await this.cacheService.delPattern(`ml:ads_campaign:${advertiserId}:*`);
      await this.cacheService.delPattern(`ml:ads_item:${advertiserId}:*`);
    }

    for (const orderId of scope.orderExternalIds) {
      await this.cacheService.del(`ml:order:${orderId}`);
    }

    for (const externalUserId of scope.externalUserIds) {
      await this.cacheService.delPattern(
        `webhook:delivery:*:${externalUserId}`,
      );
    }
  }

  private async purgeQueues(
    userId: string,
    scope: PrivacyDeletionScope,
  ): Promise<void> {
    const queues = this.syncQueues();
    for (const { name, queue } of queues) {
      const matchingJobs: Job[] = [];
      let start = 0;
      while (true) {
        const jobs = await queue.getJobs(
          [...QUEUE_JOB_TYPES],
          start,
          start + QUEUE_SCAN_PAGE_SIZE - 1,
          true,
        );

        for (const job of jobs) {
          if (this.jobMatchesScope(job, userId, scope)) {
            matchingJobs.push(job);
          }
        }

        if (jobs.length < QUEUE_SCAN_PAGE_SIZE) break;
        start += QUEUE_SCAN_PAGE_SIZE;
      }

      let removed = 0;
      for (const job of matchingJobs) {
        try {
          await job.remove();
          removed++;
        } catch (error) {
          this.logger.warn(
            `Não foi possível remover job ${job.id} da fila ${name}: ${String(error)}`,
          );
        }
      }

      if (removed > 0) {
        this.logger.log(`Removidos ${removed} jobs da fila ${name}`);
      }
    }
  }

  private jobMatchesScope(
    job: Job,
    userId: string,
    scope: PrivacyDeletionScope,
  ): boolean {
    const data = job.data as Record<string, unknown>;
    const marketplaceAccountId = data.marketplaceAccountId;
    if (
      typeof marketplaceAccountId === "string" &&
      scope.marketplaceAccountIds.includes(marketplaceAccountId)
    ) {
      return true;
    }

    const jobUserId = data.userId;
    if (typeof jobUserId === "string" && jobUserId === userId) {
      return true;
    }

    const requestedByUserId = data.requestedByUserId;
    if (typeof requestedByUserId === "string" && requestedByUserId === userId) {
      return true;
    }

    const externalUserId = data.externalUserId;
    return (
      typeof externalUserId === "string" &&
      scope.externalUserIds.includes(externalUserId)
    );
  }

  private syncQueues(): Array<{ name: string; queue: Queue }> {
    return [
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
      { name: SYNC_QUEUES.PROMOTIONS_RECONCILE, queue: this.promotionsQueue },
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
        queue: this.shipmentsQueue,
      },
      {
        name: SYNC_QUEUES.SHIPMENTS_RECONCILE,
        queue: this.shipmentsReconcileQueue,
      },
      { name: SYNC_QUEUES.ADS_RECONCILE, queue: this.adsQueue },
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
    ];
  }

  private buildAccountDeletionEmail(name: string, code: string): string {
    const safeName = name.replace(/[&<>'"]/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    })[character] ?? character);
    return `<!doctype html><html lang="pt-BR"><body style="font-family:Arial,sans-serif;color:#18181b">
      <h2>Confirme a exclusão da conta</h2>
      <p>Olá, <strong>${safeName}</strong>.</p>
      <p>Use o código abaixo para confirmar a exclusão permanente da sua conta OrbMetrics:</p>
      <p style="font-size:32px;font-weight:700;letter-spacing:8px">${code}</p>
      <p>O código expira em 10 minutos e pode ser usado uma única vez. Se não foi você, ignore este e-mail e encerre as sessões desconhecidas.</p>
    </body></html>`;
  }

  private async runBestEffort(
    label: string,
    action: () => Promise<void>,
  ): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.logger.warn(`${label} falhou: ${String(error)}`);
    }
  }
}

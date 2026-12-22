import { Processor } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { randomUUID } from "crypto";
import {
  CacheService,
  classifyMlFailureFromUnknown,
  classifyMlFailure,
  MarketplaceAccountRepository,
  MlRateLimitError,
  NotificationService,
  presentPromotionMutationFailure,
  PROMOTION_MUTATION_JOB_NAME,
  PromotionMutationJobData,
  PromotionMutationRepository,
  PromotionMutationRequestWithItems,
  sanitizeObservabilityText,
  type PromotionsSyncFailure,
  PromotionsService,
  SYNC_QUEUES,
  SyncEventService,
  TokenHealthService,
  WorkerJobExecutionService,
} from "@orbmetrics/core";
import type { NotificationType, PromotionMutationStatus } from "@prisma/client";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
  SYNC_PHASES,
} from "../sync-observability";
import { SYNC_WORKER_LOCK_DURATION_MS } from "../sync-timing.config";
import { BaseSyncProcessor } from "./base-sync.processor";
import { OperationalFailureReporterService } from "../services/operational-failure-reporter.service";

const SOURCE = "promotion_mutation";
const PHASE = SYNC_PHASES.PROMOTION_MUTATION;
const QUEUE = SYNC_QUEUES.PROMOTION_MUTATIONS;
const CHECKPOINT_INTERVAL = 10;
const PRICE_MUTATION_LOCK_TTL_SECONDS = 15 * 60;
const PRICE_COMPARE_EPSILON = 0.009;
const MAX_TRANSIENT_ITEM_RETRIES = 3;

type PromotionMutationItemFailure = { mlItemId: string; error: unknown };

type ListingPriceMutationContext = {
  before: number;
  requested: number;
  changed: boolean;
};

type ListingPriceLock = {
  key: string;
  token: string;
};

interface PromotionMutationApplyResult {
  failures: PromotionMutationItemFailure[];
  interruptedByDeletedCampaign?: {
    message: string;
  };
}

@Processor(QUEUE, {
  concurrency: 1,
  lockDuration: SYNC_WORKER_LOCK_DURATION_MS.marketplaceExternal,
})
export class PromotionMutationProcessor extends BaseSyncProcessor<PromotionMutationJobData> {
  constructor(
    private readonly mutationRepository: PromotionMutationRepository,
    private readonly promotionsService: PromotionsService,
    private readonly tokenHealthService: TokenHealthService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly syncEventService: SyncEventService,
    private readonly failureReporter: OperationalFailureReporterService,
    private readonly notificationService: NotificationService,
    private readonly cacheService: CacheService,
    workerJobExecutionService: WorkerJobExecutionService,
  ) {
    super(PromotionMutationProcessor.name, workerJobExecutionService);
  }

  async process(job: Job<PromotionMutationJobData>): Promise<void> {
    if (job.name !== PROMOTION_MUTATION_JOB_NAME) {
      this.logger.warn(`Job ignorado: nome inesperado ${job.name}`);
      return;
    }

    const { requestId, marketplaceAccountId, marketplace, userId } = job.data;
    const request = await this.mutationRepository.findWithItems(requestId);
    if (!request) {
      this.logger.warn(`Mutação de promoção ${requestId} não encontrada`);
      return;
    }
    if (
      request.status === "COMPLETED" ||
      request.status === "PARTIAL" ||
      request.status === "FAILED"
    ) {
      return;
    }

    const refreshedAccount = await this.loadValidAccount(
      marketplaceAccountId,
      this.tokenHealthService,
      this.accountRepository,
    );
    if (!refreshedAccount) {
      await this.failRequestAndNotify(
        requestId,
        userId,
        request.requestedByUserId,
        "Conta inativa ou com token inválido para processar a promoção.",
        request.campaignName,
        request.campaignMlId,
        marketplaceAccountId,
        "sua conta",
      );
      return;
    }

    await this.recordEvent(this.syncEventService, {
      marketplaceAccountId,
      userId,
      marketplace,
      source: SOURCE,
      queueName: QUEUE,
      eventType: SYNC_EVENT_TYPES.JOB_STARTED,
      phase: PHASE,
      status: SYNC_EVENT_STATUSES.RUNNING,
      jobId: String(job.id),
      attempt: job.attemptsMade + 1,
      metadata: buildSyncMetadata({
        requestId,
        operation: request.operation,
        totalItems: request.totalItems,
      }),
    });

    let currentCampaignId = request.campaignMlId;
    try {
      await this.mutationRepository.markStatus(
        requestId,
        request.campaignMlId
          ? "APPLYING_ITEMS"
          : "CREATING_CAMPAIGN",
        { startedAt: request.startedAt ?? new Date(), error: null },
      );

      const campaign = request.campaignMlId
        ? { id: request.campaignMlId, type: request.campaignType ?? "SELLER_CAMPAIGN" }
        : await this.createCampaign(requestId, marketplaceAccountId, request);
      currentCampaignId = campaign.id;

      const applyResult = await this.applyPendingItems({
        job,
        requestId,
        marketplaceAccountId,
        marketplace,
        userId,
        campaignId: campaign.id,
        campaignType: campaign.type,
        operation: request.operation,
        items: request.items,
      });
      const itemFailures = applyResult.failures;
      let interruptedByDeletedCampaignMessage =
        applyResult.interruptedByDeletedCampaign?.message ?? null;

      let syncFailure: PromotionsSyncFailure | null = null;
      if (!applyResult.interruptedByDeletedCampaign) {
        await this.mutationRepository.markStatus(
          requestId,
          "SYNCING",
        );
        const syncResult =
          await this.promotionsService.syncSinglePromotionDetailed(
            marketplaceAccountId,
            campaign.id,
            campaign.type,
          );
        syncFailure = syncResult.failure;
        if (syncFailure && this.isCampaignDeletedMessage(syncFailure.error)) {
          interruptedByDeletedCampaignMessage = `A campanha ${campaign.id} foi removida no Mercado Livre. Interrompemos o processamento e nenhum novo item será enviado.`;
          syncFailure = null;
        }
      }

      const counters = await this.mutationRepository.refreshCounters(requestId);
      const finalStatus =
        interruptedByDeletedCampaignMessage || counters.failedItems > 0 || syncFailure
          ? "PARTIAL"
          : "COMPLETED";
      const message =
        interruptedByDeletedCampaignMessage ??
        (syncFailure
          ? `Sync final da promoção falhou: ${sanitizeObservabilityText(syncFailure.error, 1_000)}`
          : itemFailures.length > 0
            ? `${itemFailures.length} item(ns) falharam ao entrar na promoção.`
            : null);

      await this.mutationRepository.finish(
        requestId,
        finalStatus,
        counters,
        message,
      );

      if (itemFailures.length > 0) {
        await this.reportItemFailures({
          requestId,
          marketplaceAccountId,
          marketplace,
          userId,
          jobId: String(job.id),
          failures: itemFailures,
        });
      }
      if (syncFailure) {
        const resolution = classifyMlFailure({
          statusCode: syncFailure.statusCode ?? null,
          errorMessage: syncFailure.error,
        });
        await this.failureReporter.reportUnitPartialFailures({
          marketplaceAccountId,
          userId,
          marketplace,
          source: SOURCE,
          queueName: QUEUE,
          phase: PHASE,
          jobId: String(job.id),
          message: "Sync final da promoção falhou após mutação",
          context: { requestId, campaignId: campaign.id },
          failures: [
            {
              resourceType: "promotion",
              resourceId: campaign.id,
              classification: resolution.classification,
              retryable: resolution.retryable,
              errorCode: syncFailure.statusCode ? String(syncFailure.statusCode) : null,
              errorMessage: resolution.errorMessage,
              metadata: { requestId },
            },
          ],
        });
      }

      await this.recordEvent(this.syncEventService, {
        marketplaceAccountId,
        userId,
        marketplace,
        source: SOURCE,
        queueName: QUEUE,
        eventType: SYNC_EVENT_TYPES.JOB_COMPLETED,
        phase: PHASE,
        status:
          finalStatus === "COMPLETED"
            ? SYNC_EVENT_STATUSES.COMPLETED
            : SYNC_EVENT_STATUSES.PARTIAL,
        jobId: String(job.id),
        attempt: job.attemptsMade + 1,
        message: message ?? undefined,
        metadata: buildSyncMetadata({
          requestId,
          campaignId: campaign.id,
          campaignType: campaign.type,
          ...counters,
        }),
      });

      await this.notifyFinished({
        ownerId: userId,
        requestedByUserId: request.requestedByUserId,
        requestId,
        marketplaceAccountId,
        accountLabel:
          refreshedAccount.sellerName?.trim() || refreshedAccount.externalId,
        campaignId: campaign.id,
        campaignName: request.campaignName,
        status: finalStatus,
        counters,
        message,
        partialTitle: interruptedByDeletedCampaignMessage
          ? "Promoção interrompida"
          : undefined,
      });
    } catch (error) {
      if (
        await this.failureReporter.handleAccountActionRequired({
          job,
          marketplaceAccountId,
          userId,
          marketplace,
          source: SOURCE,
          queueName: QUEUE,
          phase: PHASE,
          error,
        })
      ) {
        await this.failRequestAndNotify(
          requestId,
          userId,
          request.requestedByUserId,
          "A conta precisa de uma ação do lojista antes de processar a promoção.",
          request.campaignName,
          currentCampaignId,
          marketplaceAccountId,
          refreshedAccount.sellerName?.trim() || refreshedAccount.externalId,
        );
        return;
      }

      if (error instanceof MlRateLimitError) {
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId,
          userId,
          marketplace,
          source: SOURCE,
          queueName: QUEUE,
          eventType: SYNC_EVENT_TYPES.RATE_LIMIT_HIT,
          phase: PHASE,
          status: SYNC_EVENT_STATUSES.REQUEUED,
          jobId: String(job.id),
          attempt: job.attemptsMade + 1,
          message: error.message,
          metadata: buildSyncMetadata({ requestId }),
        });
        if (this.isTerminalAttempt(job)) {
          await this.failRequestAndNotify(
            requestId,
            userId,
            request.requestedByUserId,
            error.message,
            request.campaignName,
            currentCampaignId,
            marketplaceAccountId,
            refreshedAccount.sellerName?.trim() || refreshedAccount.externalId,
          );
        }
      } else if (this.isTerminalAttempt(job)) {
        await this.failRequestAndNotify(
          requestId,
          userId,
          request.requestedByUserId,
          this.providerErrorMessage(error),
          request.campaignName,
          currentCampaignId,
          marketplaceAccountId,
          refreshedAccount.sellerName?.trim() || refreshedAccount.externalId,
        );
      }

      await this.failureReporter.reportTerminalJobFailure({
        job,
        marketplaceAccountId,
        userId,
        marketplace,
        source: SOURCE,
        queueName: QUEUE,
        phase: PHASE,
        error,
      });
      throw error;
    }
  }

  private async createCampaign(
    requestId: string,
    marketplaceAccountId: string,
    request: PromotionMutationRequestWithItems,
  ): Promise<{ id: string; type: string }> {
    const campaign = await this.promotionsService.createCampaignOnMarketplace(
      marketplaceAccountId,
      {
        name: request.campaignName,
        startDate: request.startDate,
        finishDate: request.finishDate,
      },
    );
    await this.mutationRepository.setCampaignCreated(requestId, {
      id: campaign.id,
      type: campaign.type,
    });
    return { id: campaign.id, type: campaign.type };
  }

  private async applyPendingItems(input: {
    job: Job<PromotionMutationJobData>;
    requestId: string;
    marketplaceAccountId: string;
    marketplace: PromotionMutationJobData["marketplace"];
    userId: string;
    campaignId: string;
    campaignType: string;
    operation: PromotionMutationRequestWithItems["operation"];
    items: PromotionMutationRequestWithItems["items"];
  }): Promise<PromotionMutationApplyResult> {
    const failures: PromotionMutationItemFailure[] = [];
    const pendingItems = input.items.filter(
      (item) => item.status === "PENDING",
    );

    await this.mutationRepository.markStatus(
      input.requestId,
      "APPLYING_ITEMS",
      {
        campaignMlId: input.campaignId,
        campaignType: input.campaignType,
      },
    );

    for (let index = 0; index < pendingItems.length; index++) {
      const item = pendingItems[index]!;
      let listingPriceLock: ListingPriceLock | null = null;
      let listingPriceMutation: ListingPriceMutationContext | null = null;
      try {
        if (item.listingPriceRequested !== null) {
          listingPriceLock = await this.acquireListingPriceLock(
            input.marketplaceAccountId,
            item.mlItemId,
            input.requestId,
          );
          if (!listingPriceLock) {
            const message = `O anúncio ${item.mlItemId} já está em alteração de preço por outro processamento. Tente novamente quando o job atual finalizar.`;
            failures.push({ mlItemId: item.mlItemId, error: new Error(message) });
            await this.mutationRepository.markItemFailed(
              input.requestId,
              item.mlItemId,
              message,
            );
            continue;
          }

          const prepared = await this.prepareListingPriceMutation({
            requestId: input.requestId,
            marketplaceAccountId: input.marketplaceAccountId,
            item,
          });
          if (prepared.failedMessage) {
            failures.push({
              mlItemId: item.mlItemId,
              error: new Error(prepared.failedMessage),
            });
            await this.mutationRepository.markItemFailed(
              input.requestId,
              item.mlItemId,
              prepared.failedMessage,
            );
            continue;
          }
          listingPriceMutation = prepared.context;
        }

        await this.promotionsService.addItem(input.marketplaceAccountId, item.mlItemId, {
          promotionId: input.campaignId,
          promotionType: input.campaignType,
          ...(item.dealPrice !== null ? { dealPrice: item.dealPrice } : {}),
          ...(item.topDealPrice ? { topDealPrice: item.topDealPrice } : {}),
          ...(item.stock ? { stock: item.stock } : {}),
          ...(item.offerId ? { offerId: item.offerId } : {}),
        });
        await this.mutationRepository.markItemSuccess(
          input.requestId,
          item.mlItemId,
        );
      } catch (error) {
        if (error instanceof MlRateLimitError) {
          await this.mutationRepository.refreshCounters(input.requestId);
          throw error;
        }
        if (listingPriceMutation?.changed) {
          await this.rollbackListingPriceIfNeeded({
            marketplaceAccountId: input.marketplaceAccountId,
            requestId: input.requestId,
            mlItemId: item.mlItemId,
            mutation: listingPriceMutation,
          });
        }
        if (this.isCampaignDeletedDuringMutation(error)) {
          const message = `A campanha ${input.campaignId} foi removida no Mercado Livre. Interrompemos o processamento e nenhum novo item será enviado.`;
          await this.mutationRepository.markPendingItemsFailed(
            input.requestId,
            message,
          );
          await this.mutationRepository.refreshCounters(input.requestId);
          return {
            failures,
            interruptedByDeletedCampaign: { message },
          };
        }
        if (
          !this.isTerminalAttempt(input.job) &&
          this.shouldRetryTransientItem(error, item.attempts)
        ) {
          await this.mutationRepository.markItemTransientRetry(
            input.requestId,
            item.mlItemId,
            this.providerErrorMessage(error),
          );
          await this.mutationRepository.refreshCounters(input.requestId);
          throw error;
        }
        failures.push({ mlItemId: item.mlItemId, error });
        await this.mutationRepository.markItemFailed(
          input.requestId,
          item.mlItemId,
          this.providerErrorMessage(error),
        );
      } finally {
        if (listingPriceLock) {
          await this.cacheService.deleteIfMatchesRaw(
            listingPriceLock.key,
            listingPriceLock.token,
          );
        }
      }

      if ((index + 1) % CHECKPOINT_INTERVAL === 0) {
        const counters = await this.mutationRepository.refreshCounters(
          input.requestId,
        );
        await this.recordEvent(this.syncEventService, {
          marketplaceAccountId: input.marketplaceAccountId,
          userId: input.userId,
          marketplace: input.marketplace,
          source: SOURCE,
          queueName: QUEUE,
          eventType: SYNC_EVENT_TYPES.CHECKPOINT_SAVED,
          phase: PHASE,
          status: SYNC_EVENT_STATUSES.RUNNING,
          jobId: String(input.job.id),
          attempt: input.job.attemptsMade + 1,
          metadata: buildSyncMetadata({
            requestId: input.requestId,
            campaignId: input.campaignId,
            ...counters,
          }),
        });
      }
    }

    await this.mutationRepository.refreshCounters(input.requestId);
    return { failures };
  }

  private async prepareListingPriceMutation(input: {
    requestId: string;
    marketplaceAccountId: string;
    item: PromotionMutationRequestWithItems["items"][number];
  }): Promise<{
    context: ListingPriceMutationContext | null;
    failedMessage?: string;
  }> {
    const requested = this.roundMoney(input.item.listingPriceRequested ?? 0);
    if (!Number.isFinite(requested) || requested <= 0) {
      return {
        context: null,
        failedMessage: `Preço novo inválido para o anúncio ${input.item.mlItemId}.`,
      };
    }

    const state = await this.promotionsService.getListingPriceState(
      input.marketplaceAccountId,
      input.item.mlItemId,
    );

    if (state.hasPriceAutomation) {
      return {
        context: null,
        failedMessage: `O anúncio ${input.item.mlItemId} está com preço automatizado no Mercado Livre. Não é possível alterar o preço antes de inserir na promoção.`,
      };
    }

    if (state.hasVariations) {
      return {
        context: null,
        failedMessage: `O anúncio ${input.item.mlItemId} possui variações. A alteração de preço do anúncio pela promoção ainda não suporta variações.`,
      };
    }

    const currentPrice = this.roundMoney(state.price);
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
      return {
        context: null,
        failedMessage: `Não foi possível ler o preço atual do anúncio ${input.item.mlItemId}.`,
      };
    }

    if (this.pricesEqual(currentPrice, requested)) {
      const pendingBefore = input.item.listingPriceBefore;
      if (
        input.item.listingPriceRollbackStatus === "PENDING" &&
        typeof pendingBefore === "number" &&
        Number.isFinite(pendingBefore) &&
        !this.pricesEqual(pendingBefore, requested)
      ) {
        return {
          context: {
            before: this.roundMoney(pendingBefore),
            requested,
            changed: true,
          },
        };
      }

      return {
        context: { before: currentPrice, requested, changed: false },
      };
    }

    const context: ListingPriceMutationContext = {
      before: currentPrice,
      requested,
      changed: true,
    };
    await this.mutationRepository.markListingPriceApplied(
      input.requestId,
      input.item.mlItemId,
      { before: context.before, requested },
    );

    try {
      await this.promotionsService.updateItemListingPrice(
        input.marketplaceAccountId,
        input.item.mlItemId,
        requested,
      );
      const verified = await this.promotionsService.getListingPriceState(
        input.marketplaceAccountId,
        input.item.mlItemId,
      );
      if (!this.pricesEqual(verified.price, requested)) {
        await this.rollbackListingPriceIfNeeded({
          marketplaceAccountId: input.marketplaceAccountId,
          requestId: input.requestId,
          mlItemId: input.item.mlItemId,
          mutation: context,
          cause: `Mercado Livre não confirmou o preço ${this.formatMoney(requested)} após a alteração.`,
        });
        return {
          context,
          failedMessage: `Não foi possível confirmar a alteração de preço do anúncio ${input.item.mlItemId}.`,
        };
      }
    } catch (error) {
      if (error instanceof MlRateLimitError) {
        throw error;
      }
      await this.rollbackListingPriceIfNeeded({
        marketplaceAccountId: input.marketplaceAccountId,
        requestId: input.requestId,
        mlItemId: input.item.mlItemId,
        mutation: context,
        cause: this.providerErrorMessage(error),
      });
      return {
        context,
        failedMessage: `Falha ao alterar o preço do anúncio ${input.item.mlItemId}: ${this.providerErrorMessage(error)}`,
      };
    }

    return { context };
  }

  private async rollbackListingPriceIfNeeded(input: {
    marketplaceAccountId: string;
    requestId: string;
    mlItemId: string;
    mutation: ListingPriceMutationContext;
    cause?: string;
  }): Promise<void> {
    try {
      const state = await this.promotionsService.getListingPriceState(
        input.marketplaceAccountId,
        input.mlItemId,
      );
      const currentPrice = this.roundMoney(state.price);
      const cause = input.cause ? ` Motivo: ${input.cause}` : "";

      if (this.pricesEqual(currentPrice, input.mutation.before)) {
        await this.mutationRepository.markListingPriceRollback(
          input.requestId,
          input.mlItemId,
          "NOT_NEEDED",
          `Rollback não necessário; preço atual já é ${this.formatMoney(input.mutation.before)}.${cause}`,
        );
        return;
      }

      if (!this.pricesEqual(currentPrice, input.mutation.requested)) {
        await this.mutationRepository.markListingPriceRollback(
          input.requestId,
          input.mlItemId,
          "SKIPPED_PRICE_CHANGED",
          `Rollback ignorado; preço atual ${this.formatMoney(currentPrice)} difere do preço aplicado pela Orb ${this.formatMoney(input.mutation.requested)}.${cause}`,
        );
        return;
      }

      await this.promotionsService.updateItemListingPrice(
        input.marketplaceAccountId,
        input.mlItemId,
        input.mutation.before,
      );
      const verified = await this.promotionsService.getListingPriceState(
        input.marketplaceAccountId,
        input.mlItemId,
      );

      if (this.pricesEqual(verified.price, input.mutation.before)) {
        await this.mutationRepository.markListingPriceRollback(
          input.requestId,
          input.mlItemId,
          "ROLLED_BACK",
          input.cause ?? null,
        );
        return;
      }

      await this.mutationRepository.markListingPriceRollback(
        input.requestId,
        input.mlItemId,
        "FAILED",
        `Rollback não confirmado; preço atual ${this.formatMoney(verified.price)}.${cause}`,
      );
    } catch (error) {
      if (error instanceof MlRateLimitError) {
        throw error;
      }
      await this.mutationRepository.markListingPriceRollback(
        input.requestId,
        input.mlItemId,
        "FAILED",
        this.providerErrorMessage(error),
      );
    }
  }

  private async acquireListingPriceLock(
    marketplaceAccountId: string,
    mlItemId: string,
    requestId: string,
  ): Promise<ListingPriceLock | null> {
    const key = `promotion-price-mutation:${marketplaceAccountId}:${mlItemId}`;
    const token = `${requestId}:${mlItemId}:${randomUUID()}`;
    const acquired = await this.cacheService.setIfAbsentRaw(
      key,
      token,
      PRICE_MUTATION_LOCK_TTL_SECONDS,
    );

    return acquired ? { key, token } : null;
  }

  private pricesEqual(a: number, b: number): boolean {
    return Math.abs(this.roundMoney(a) - this.roundMoney(b)) <= PRICE_COMPARE_EPSILON;
  }

  private roundMoney(value: number): number {
    return Math.round(Number(value) * 100) / 100;
  }

  private async reportItemFailures(input: {
    requestId: string;
    marketplaceAccountId: string;
    marketplace: PromotionMutationJobData["marketplace"];
    userId: string;
    jobId: string;
    failures: PromotionMutationItemFailure[];
  }): Promise<void> {
    await this.failureReporter.reportUnitPartialFailures({
      marketplaceAccountId: input.marketplaceAccountId,
      userId: input.userId,
      marketplace: input.marketplace,
      source: SOURCE,
      queueName: QUEUE,
      phase: PHASE,
      jobId: input.jobId,
      message: `${input.failures.length} item(ns) falharam ao entrar na promoção`,
      context: { requestId: input.requestId },
      failures: input.failures.map((failure) => {
        const resolution = classifyMlFailureFromUnknown(failure.error);
        return {
          resourceType: "promotion_item",
          resourceId: failure.mlItemId,
          classification: resolution.classification,
          retryable: resolution.retryable,
          errorCode: resolution.statusCode ? String(resolution.statusCode) : null,
          errorMessage: resolution.errorMessage,
          metadata: { requestId: input.requestId },
        };
      }),
    });
  }

  private async notifyFinished(input: {
    ownerId: string;
    requestedByUserId: string | null;
    requestId: string;
    marketplaceAccountId: string;
    accountLabel: string;
    campaignId: string;
    campaignName: string;
    status: Extract<PromotionMutationStatus, "COMPLETED" | "PARTIAL">;
    counters: {
      totalItems: number;
      processedItems: number;
      successItems: number;
      failedItems: number;
    };
    message?: string | null;
    partialTitle?: string;
  }): Promise<void> {
    const actionUrl = this.processingActionUrl(
      input.marketplaceAccountId,
      input.requestId,
    );
    if (input.status === "COMPLETED") {
      await this.createTerminalNotifications(
        this.notificationRecipients(input.ownerId, input.requestedByUserId),
        "PROMOTION_PROCESSING_COMPLETED",
        `Campanha pronta em ${input.accountLabel}`,
        input.counters.totalItems > 0
          ? `${input.campaignName} terminou com ${input.counters.successItems} de ${input.counters.totalItems} itens adicionados.`
          : `${input.campaignName} foi criada com sucesso.`,
        `promotion-mutation:${input.requestId}:COMPLETED`,
        {
          requestId: input.requestId,
          marketplaceAccountId: input.marketplaceAccountId,
          campaignId: input.campaignId,
          status: input.status,
          ...input.counters,
          actionUrl,
        },
      );
      return;
    }

    await this.createTerminalNotifications(
      this.notificationRecipients(input.ownerId, input.requestedByUserId),
      "PROMOTION_PROCESSING_PARTIAL",
      input.partialTitle ?? `Campanha com pendências em ${input.accountLabel}`,
      input.counters.failedItems > 0
        ? `${input.counters.successItems} itens foram adicionados e ${input.counters.failedItems} não entraram. Veja quais e por quê.`
        : `${input.campaignName} foi criada, mas a conferência final não terminou. Veja os detalhes.`,
      `promotion-mutation:${input.requestId}:PARTIAL`,
      {
        requestId: input.requestId,
        marketplaceAccountId: input.marketplaceAccountId,
        campaignId: input.campaignId,
        status: input.status,
        ...input.counters,
        actionUrl,
      },
    );
  }

  private async failRequestAndNotify(
    requestId: string,
    ownerId: string,
    requestedByUserId: string | null,
    error: string,
    campaignName: string,
    campaignId: string | null,
    marketplaceAccountId: string,
    accountLabel: string,
  ): Promise<void> {
    const safeError = sanitizeObservabilityText(error, 2_000);
    await this.mutationRepository.fail(requestId, safeError);
    const failure = presentPromotionMutationFailure(safeError, {
      stage: campaignId ? "item_application" : "campaign_creation",
    });
    await this.createTerminalNotifications(
      this.notificationRecipients(ownerId, requestedByUserId),
      "PROMOTION_PROCESSING_FAILED",
      `Não foi possível concluir em ${accountLabel}`,
      `${campaignName} não foi concluída. ${failure?.message ?? "Revise os dados e tente novamente."}`,
      `promotion-mutation:${requestId}:FAILED`,
      {
        requestId,
        marketplaceAccountId,
        campaignId,
        status: "FAILED",
        actionUrl: this.processingActionUrl(marketplaceAccountId, requestId),
      },
    );
  }

  private notificationRecipients(
    ownerId: string,
    requestedByUserId: string | null,
  ): string[] {
    return Array.from(
      new Set([ownerId, requestedByUserId].filter((id): id is string => Boolean(id))),
    );
  }

  private async createTerminalNotifications(
    userIds: string[],
    type: NotificationType,
    title: string,
    body: string,
    dedupeKey: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    for (const userId of userIds) {
      try {
        await this.notificationService.createOnce(
          userId,
          type,
          title,
          body,
          dedupeKey,
          data,
        );
      } catch (error) {
        this.logger.warn(
          `Falha ao notificar término de promoção requestId=${String(data.requestId)} userId=${userId}: ${sanitizeObservabilityText(this.errorMessage(error), 500)}`,
        );
      }
    }
  }

  private processingActionUrl(
    marketplaceAccountId: string,
    requestId: string,
  ): string {
    return `/dashboard/gestao/promocoes?accountId=${encodeURIComponent(marketplaceAccountId)}&processamento=${encodeURIComponent(requestId)}`;
  }

  private isTerminalAttempt(job: Job<PromotionMutationJobData>): boolean {
    const attempts = typeof job.opts.attempts === "number" ? job.opts.attempts : 1;
    return job.attemptsMade + 1 >= attempts;
  }

  private isCampaignDeletedDuringMutation(error: unknown): boolean {
    return this.isCampaignDeletedMessage(this.providerErrorMessage(error));
  }

  private shouldRetryTransientItem(error: unknown, attempts: number): boolean {
    const resolution = classifyMlFailureFromUnknown(error);
    return (
      resolution.retryable &&
      resolution.category === "transient" &&
      attempts < MAX_TRANSIENT_ITEM_RETRIES
    );
  }

  private isCampaignDeletedMessage(message: string): boolean {
    const lower = message.toLowerCase();
    return (
      lower.includes("promotion status is not valid (deleted)") ||
      lower.includes("campaign finished")
    );
  }

  private providerErrorMessage(error: unknown): string {
    const resolution = classifyMlFailureFromUnknown(error);
    return sanitizeObservabilityText(
      resolution.errorMessage || this.errorMessage(error),
      2_000,
    );
  }

  private formatMoney(value: number): string {
    return value.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }

  private errorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
  }
}

import {
  BadRequestException,
  Injectable,
  Logger,
  NotImplementedException,
} from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Marketplace } from "@prisma/client";
import { Queue } from "bullmq";
import { randomUUID } from "node:crypto";
import {
  MarketplaceAccountScopeService,
  MarketplaceAccountService,
  POSITIONING_ANALYSIS_JOB_NAME,
  PositioningAnalysisJobData,
  PositioningAnalysisHistoryResponse,
  PositioningAnalysisState,
  PositioningAnalysisStateService,
  SYNC_QUEUES,
} from "@orbmetrics/core";

@Injectable()
export class PositioningService {
  private readonly logger = new Logger(PositioningService.name);

  constructor(
    private readonly scopeService: MarketplaceAccountScopeService,
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly stateService: PositioningAnalysisStateService,
    @InjectQueue(SYNC_QUEUES.POSITIONING_ANALYSIS)
    private readonly positioningQueue: Queue<PositioningAnalysisJobData>,
  ) {}

  async enqueueSearch(input: {
    userId: string;
    requestedByUserId: string;
    marketplaceAccountId: string;
    query: string;
  }): Promise<PositioningAnalysisState> {
    const normalizedQuery = this.normalizeQuery(input.query);

    await this.scopeService.resolve(
      input.userId,
      { marketplaceAccountId: input.marketplaceAccountId },
    );

    const account = await this.marketplaceAccountService.findById(
      input.marketplaceAccountId,
    );
    if (!account || !account.isActive) {
      throw new BadRequestException(
        "Conta conectada inválida ou não está mais ativa",
      );
    }
    if (account.marketplace !== Marketplace.MERCADO_LIVRE) {
      throw new NotImplementedException(
        "Análise de posicionamento ainda não está disponível para este marketplace",
      );
    }

    const requestId = randomUUID();
    const jobId = `positioning-${requestId}`;
    const now = new Date().toISOString();
    const cacheKey = this.stateService.buildCacheKey({
      userId: input.userId,
      marketplaceAccountId: input.marketplaceAccountId,
      query: normalizedQuery,
    });
    const cached = await this.stateService.getCompletedCache(cacheKey);
    if (cached) {
      const cachedState: PositioningAnalysisState = {
        requestId,
        jobId: null,
        userId: input.userId,
        requestedByUserId: input.requestedByUserId,
        marketplaceAccountId: input.marketplaceAccountId,
        marketplace: account.marketplace,
        sellerName: account.sellerName ?? null,
        query: normalizedQuery,
        status: "completed",
        progress: 100,
        message: "Resultado recente carregado do cache.",
        createdAt: now,
        updatedAt: now,
        response: cached,
      };
      await this.stateService.setState(cachedState);
      this.logger.log(
        `[positioning] cache_hit requestId=${requestId} marketplaceAccountId=${input.marketplaceAccountId} query=${JSON.stringify(normalizedQuery)} searchedResults=${cached.searchedResults}`,
      );
      return cachedState;
    }

    const queuedState: PositioningAnalysisState = {
      requestId,
      jobId,
      userId: input.userId,
      requestedByUserId: input.requestedByUserId,
      marketplaceAccountId: input.marketplaceAccountId,
      marketplace: account.marketplace,
      sellerName: account.sellerName ?? null,
      query: normalizedQuery,
      status: "queued",
      progress: 5,
      message: "Preparando a análise de posicionamento.",
      createdAt: now,
      updatedAt: now,
      response: null,
    };
    await this.stateService.setState(queuedState);

    try {
      await this.positioningQueue.add(
        POSITIONING_ANALYSIS_JOB_NAME,
        {
          requestId,
          userId: input.userId,
          requestedByUserId: input.requestedByUserId,
          marketplaceAccountId: input.marketplaceAccountId,
          marketplace: account.marketplace,
          sellerName: account.sellerName ?? null,
          query: normalizedQuery,
          cacheKey,
        },
        {
          jobId,
          attempts: 2,
          backoff: { type: "exponential", delay: 30_000 },
          removeOnComplete: 50,
          removeOnFail: false,
        },
      );
    } catch (error) {
      const failedState = this.transition(queuedState, {
        status: "failed",
        progress: 100,
        message: "Não foi possível iniciar a análise.",
        error: error instanceof Error ? error.message : String(error),
      });
      await this.stateService.setState(failedState);
      throw error;
    }

    this.logger.log(
      `[positioning] queued requestId=${requestId} jobId=${jobId} userId=${input.userId} marketplaceAccountId=${input.marketplaceAccountId} query=${JSON.stringify(normalizedQuery)}`,
    );

    return queuedState;
  }

  getState(
    userId: string,
    requestId: string,
  ): Promise<PositioningAnalysisState> {
    return this.stateService.getStateOrThrow(userId, requestId);
  }

  getHistory(userId: string): Promise<PositioningAnalysisHistoryResponse> {
    return this.stateService.getHistory(userId);
  }

  removeHistoryEntry(userId: string, requestId: string): Promise<void> {
    return this.stateService.removeHistoryEntry(userId, requestId);
  }

  createStream(userId: string, requestId: string) {
    return this.stateService.createStream(userId, requestId);
  }

  private normalizeQuery(query: string): string {
    const normalizedQuery = query.trim().replace(/\s+/g, " ");
    if (normalizedQuery.length < 3) {
      throw new BadRequestException("A busca deve ter pelo menos 3 caracteres");
    }
    return normalizedQuery;
  }

  private transition(
    state: PositioningAnalysisState,
    patch: Partial<PositioningAnalysisState>,
  ): PositioningAnalysisState {
    return {
      ...state,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
  }
}

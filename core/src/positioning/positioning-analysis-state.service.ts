import {
  Injectable,
  Logger,
  MessageEvent,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { EventEmitter } from "events";
import Redis from "ioredis";
import { randomUUID, createHash } from "node:crypto";
import { CacheService } from "../cache/cache.service";
import type {
  PositioningAnalysisEvent,
  PositioningAnalysisHistoryEntry,
  PositioningAnalysisHistoryResponse,
  PositioningAnalysisState,
  PositioningSearchResponse,
} from "./positioning-analysis.types";

const POSITIONING_STATE_TTL_SECONDS = 30 * 60;
const POSITIONING_COMPLETED_CACHE_TTL_SECONDS = 2 * 60;
const POSITIONING_RECENT_TTL_SECONDS = 24 * 60 * 60;
const POSITIONING_RECENT_LIMIT = 10;
const POSITIONING_PUBSUB_PREFIX = "orbmetrics:positioning:";

type PositioningPubSubMessage = {
  originInstanceId: string;
  event: PositioningAnalysisEvent;
};

@Injectable()
export class PositioningAnalysisStateService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PositioningAnalysisStateService.name);
  private readonly emitter = new EventEmitter();
  private readonly instanceId = randomUUID();
  private subscriber?: Redis;

  constructor(private readonly cacheService: CacheService) {
    this.emitter.setMaxListeners(500);
  }

  async onModuleInit(): Promise<void> {
    this.subscriber = new Redis(
      process.env.REDIS_URL ?? "redis://localhost:6380",
      {
        maxRetriesPerRequest: 3,
        lazyConnect: false,
      },
    );
    this.subscriber.on("error", (err) =>
      this.logger.warn(
        `Redis pub/sub de posicionamento indisponível: ${err.message}`,
      ),
    );
    this.subscriber.on("pmessage", (_pattern, _channel, raw) => {
      this.handlePubSubMessage(raw);
    });

    try {
      await this.subscriber.psubscribe(`${POSITIONING_PUBSUB_PREFIX}*`);
    } catch (error) {
      this.logger.warn(
        `Não foi possível assinar pub/sub de posicionamento: ${String(error)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriber) {
      await this.subscriber.quit();
    }
  }

  buildRequestKey(userId: string, requestId: string): string {
    return `positioning:${userId}:request:${requestId}`;
  }

  buildHistoryKey(userId: string): string {
    return `positioning:${userId}:recent`;
  }

  buildRecentDismissedKey(userId: string, requestId: string): string {
    return `positioning:${userId}:recent-dismissed:${requestId}`;
  }

  buildCacheKey(input: {
    userId: string;
    marketplaceAccountId: string;
    query: string;
  }): string {
    const queryHash = createHash("sha1")
      .update(input.query.trim().toLocaleLowerCase("pt-BR"))
      .digest("hex")
      .slice(0, 24);

    return [
      "positioning",
      input.userId,
      "cache",
      input.marketplaceAccountId,
      queryHash,
    ].join(":");
  }

  async getState(
    userId: string,
    requestId: string,
  ): Promise<PositioningAnalysisState | null> {
    return this.cacheService.get<PositioningAnalysisState>(
      this.buildRequestKey(userId, requestId),
    );
  }

  async getStateOrThrow(
    userId: string,
    requestId: string,
  ): Promise<PositioningAnalysisState> {
    const state = await this.getState(userId, requestId);
    if (!state) {
      throw new NotFoundException("Análise de posicionamento não encontrada");
    }
    return state;
  }

  async setState(state: PositioningAnalysisState): Promise<void> {
    await this.cacheService.set(
      this.buildRequestKey(state.userId, state.requestId),
      state,
      POSITIONING_STATE_TTL_SECONDS,
    );
    if (!(await this.isRecentDismissed(state.userId, state.requestId))) {
      await this.upsertRecentState(state);
    }
    this.emitLocal({ requestId: state.requestId, state });
    await this.publishState(state);
  }

  async getCompletedCache(
    cacheKey: string,
  ): Promise<PositioningSearchResponse | null> {
    return this.cacheService.get<PositioningSearchResponse>(cacheKey);
  }

  async setCompletedCache(
    cacheKey: string,
    response: PositioningSearchResponse,
  ): Promise<void> {
    await this.cacheService.set(
      cacheKey,
      response,
      POSITIONING_COMPLETED_CACHE_TTL_SECONDS,
    );
  }

  async getHistory(
    userId: string,
  ): Promise<PositioningAnalysisHistoryResponse> {
    const cached = await this.cacheService.get<
      PositioningAnalysisHistoryEntry[]
    >(this.buildHistoryKey(userId));
    const items = Array.isArray(cached) ? cached : [];

    return {
      items,
      ttlSeconds: POSITIONING_RECENT_TTL_SECONDS,
    };
  }

  async removeHistoryEntry(userId: string, requestId: string): Promise<void> {
    await this.cacheService.set(
      this.buildRecentDismissedKey(userId, requestId),
      true,
      POSITIONING_RECENT_TTL_SECONDS,
    );

    const key = this.buildHistoryKey(userId);
    const cached =
      await this.cacheService.get<PositioningAnalysisHistoryEntry[]>(key);
    const current = Array.isArray(cached) ? cached : [];
    const next = current.filter((item) => item.requestId !== requestId);

    if (next.length === 0) {
      await this.cacheService.del(key);
      return;
    }

    await this.cacheService.set(key, next, POSITIONING_RECENT_TTL_SECONDS);
  }

  private async upsertRecentState(
    state: PositioningAnalysisState,
  ): Promise<void> {
    const entry = this.toRecentEntry(state);

    const key = this.buildHistoryKey(state.userId);
    const cached =
      await this.cacheService.get<PositioningAnalysisHistoryEntry[]>(key);
    const current = Array.isArray(cached) ? cached : [];
    const next = [
      entry,
      ...current.filter((item) => item.requestId !== entry.requestId),
    ]
      .sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
      .slice(0, POSITIONING_RECENT_LIMIT);

    await this.cacheService.set(key, next, POSITIONING_RECENT_TTL_SECONDS);
  }

  private toRecentEntry(
    state: PositioningAnalysisState,
  ): PositioningAnalysisHistoryEntry {
    return {
      requestId: state.requestId,
      marketplaceAccountId: state.marketplaceAccountId,
      sellerName: state.sellerName,
      query: state.query,
      status: state.status,
      progress: state.progress,
      message: state.message,
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
      completedAt: state.status === "completed" ? state.updatedAt : null,
      bestPosition: state.response?.summary.bestPosition ?? null,
      ownFoundCount: state.response?.summary.ownFoundCount ?? null,
      searchedResults: state.response?.searchedResults ?? null,
      maxResultsScanned: state.response?.maxResultsScanned ?? null,
      response: state.response ?? null,
      error: state.error ?? null,
    };
  }

  private async isRecentDismissed(
    userId: string,
    requestId: string,
  ): Promise<boolean> {
    return (
      (await this.cacheService.get<boolean>(
        this.buildRecentDismissedKey(userId, requestId),
      )) === true
    );
  }

  createStream(userId: string, requestId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const eventName = `positioning:${requestId}`;
      const listener = (event: PositioningAnalysisEvent) => {
        if (event.state.userId !== userId) return;
        subscriber.next({ data: event.state });
      };

      const heartbeat = setInterval(() => {
        subscriber.next({ data: "" });
      }, 15000);

      this.emitter.on(eventName, listener);

      void this.getState(userId, requestId)
        .then((state) => {
          if (state) {
            subscriber.next({ data: state });
          }
        })
        .catch(() => undefined);

      return () => {
        clearInterval(heartbeat);
        this.emitter.off(eventName, listener);
      };
    });
  }

  private emitLocal(event: PositioningAnalysisEvent): void {
    this.emitter.emit(`positioning:${event.requestId}`, event);
  }

  private async publishState(state: PositioningAnalysisState): Promise<void> {
    try {
      await this.cacheService.publish(
        `${POSITIONING_PUBSUB_PREFIX}${state.requestId}`,
        {
          originInstanceId: this.instanceId,
          event: { requestId: state.requestId, state },
        } satisfies PositioningPubSubMessage,
      );
    } catch (error) {
      this.logger.warn(
        `Falha ao publicar evento de posicionamento no Redis: ${String(error)}`,
      );
    }
  }

  private handlePubSubMessage(raw: string): void {
    try {
      const message = JSON.parse(raw) as PositioningPubSubMessage;
      if (message.originInstanceId === this.instanceId) return;
      if (!message.event?.requestId || !message.event.state) return;
      this.emitLocal(message.event);
    } catch {
      // Preserva streams ativos mesmo se houver mensagem inválida.
    }
  }
}

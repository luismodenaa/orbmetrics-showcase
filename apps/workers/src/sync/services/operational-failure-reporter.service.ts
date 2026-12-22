import { Inject, Injectable, Logger } from "@nestjs/common";
import { Job, UnrecoverableError } from "bullmq";
import { Prisma } from "@prisma/client";
import { Marketplace } from "@prisma/client";
import axios from "axios";
import {
  CacheService,
  classifyMlFailureFromUnknown,
  classifyMarketplaceFailureFromUnknown,
  IMarketplaceAccountActionService,
  MARKETPLACE_ACCOUNT_ACTION_SERVICE,
  MlRateLimitError,
  NotificationService,
  OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS,
  OperationalSyncFailureClassification,
  OperationalSyncFailureService,
  SyncEventService,
} from "@orbmetrics/core";
import {
  buildSyncMetadata,
  SYNC_EVENT_STATUSES,
  SYNC_EVENT_TYPES,
} from "../sync-observability";

const ALERT_DEDUPE_TTL_SECONDS = 30 * 60;

export interface OperationalUnitFailureInput {
  resourceType: string;
  resourceId: string;
  classification: string;
  retryable: boolean;
  errorCode?: string | null;
  errorMessage: string;
  metadata?: Record<string, unknown>;
  retryPayload?: Record<string, unknown>;
}

@Injectable()
export class OperationalFailureReporterService {
  private readonly logger = new Logger(OperationalFailureReporterService.name);

  constructor(
    private readonly operationalSyncFailureService: OperationalSyncFailureService,
    @Inject(MARKETPLACE_ACCOUNT_ACTION_SERVICE)
    private readonly marketplaceAccountActionService: IMarketplaceAccountActionService,
    private readonly notificationService: NotificationService,
    private readonly syncEventService: SyncEventService,
    private readonly cacheService: CacheService,
  ) {}

  async handleAccountActionRequired<TJobData>(input: {
    job: Job<TJobData>;
    marketplaceAccountId?: string | null;
    userId?: string | null;
    marketplace?: Marketplace | null;
    source: string;
    queueName: string;
    phase?: string | null;
    error: unknown;
  }): Promise<boolean> {
    if (!input.marketplaceAccountId || !input.marketplace) {
      return false;
    }

    const resolution = classifyMarketplaceFailureFromUnknown(
      input.marketplace,
      input.error,
    );
    if (
      resolution.category !== "account_action_required" ||
      !resolution.accountActionReason
    ) {
      return false;
    }

    await this.marketplaceAccountActionService.requireAction(
      input.marketplaceAccountId,
      resolution.accountActionReason,
    );
    await this.syncEventService.recordSafe({
      marketplaceAccountId: input.marketplaceAccountId,
      userId: input.userId ?? null,
      marketplace: input.marketplace,
      source: input.source,
      queueName: input.queueName,
      eventType: SYNC_EVENT_TYPES.JOB_SKIPPED,
      phase: input.phase ?? null,
      status: SYNC_EVENT_STATUSES.SKIPPED,
      jobId: String(input.job.id ?? ""),
      attempt: input.job.attemptsMade + 1,
      message: "Sincronização pausada aguardando ação do lojista",
      metadata: buildSyncMetadata({
        classification: resolution.classification,
        actionRequiredReason: resolution.accountActionReason,
      }),
    });
    this.logger.log(
      `Job ${String(input.job.id ?? "n/a")} concluído sem falha: conta ${input.marketplaceAccountId} aguarda ${resolution.accountActionReason}`,
    );
    return true;
  }

  async reportUnitPartialFailures(input: {
    marketplaceAccountId: string;
    userId?: string | null;
    marketplace: Marketplace;
    source: string;
    queueName: string;
    phase: string;
    jobId?: string | null;
    message: string;
    context?: Record<string, unknown>;
    failures: OperationalUnitFailureInput[];
  }): Promise<void> {
    if (input.failures.length === 0) {
      return;
    }

    for (const failure of input.failures) {
      await this.operationalSyncFailureService.upsert({
        dedupeKey: this.buildUnitDedupeKey(
          input.queueName,
          input.marketplaceAccountId,
          input.phase,
          failure.resourceType,
          failure.resourceId,
          failure.classification,
        ),
        marketplaceAccountId: input.marketplaceAccountId,
        userId: input.userId ?? null,
        marketplace: input.marketplace,
        source: input.source,
        queueName: input.queueName,
        phase: input.phase,
        resourceType: failure.resourceType,
        resourceId: failure.resourceId,
        classification: failure.classification,
        retryable: failure.retryable,
        isSystemic: false,
        jobId: input.jobId ?? null,
        lastErrorCode: failure.errorCode ?? null,
        lastErrorMessage: failure.errorMessage,
        retryPayload: (failure.retryPayload as Prisma.InputJsonValue) ?? null,
        metadata: buildSyncMetadata({
          ...input.context,
          ...failure.metadata,
        }),
      });
    }

    const sample = input.failures.slice(0, 10).map((failure) => ({
      resourceType: failure.resourceType,
      resourceId: failure.resourceId,
      classification: failure.classification,
      errorCode: failure.errorCode ?? null,
      error: failure.errorMessage.slice(0, 250),
    }));

    await this.syncEventService.recordSafe({
      marketplaceAccountId: input.marketplaceAccountId,
      userId: input.userId ?? null,
      marketplace: input.marketplace,
      source: input.source,
      queueName: input.queueName,
      eventType: SYNC_EVENT_TYPES.RESOURCE_SYNC_COMPLETED,
      phase: input.phase,
      status: SYNC_EVENT_STATUSES.PARTIAL,
      jobId: input.jobId ?? null,
      message: input.message,
      metadata: buildSyncMetadata({
        ...input.context,
        failuresCount: input.failures.length,
        failuresSample: sample,
      }),
    });

    const grouped = new Map<string, OperationalUnitFailureInput[]>();
    for (const failure of input.failures) {
      const key = `${failure.classification}:${failure.resourceType}`;
      const current = grouped.get(key) ?? [];
      current.push(failure);
      grouped.set(key, current);
    }

    for (const [groupKey, failures] of grouped) {
      const alertKey = [
        "ops-failure-alert",
        input.queueName,
        input.marketplaceAccountId,
        input.phase,
        groupKey,
      ].join(":");
      const alreadySent = await this.cacheService.get<boolean>(alertKey);
      if (alreadySent) {
        continue;
      }

      await this.notificationService.sendDiscordAlert({
        channel: "workers",
        level: "warning",
        title: `Falhas parciais em ${input.source}`,
        description: `Conta ${input.marketplaceAccountId} ficou parcial em ${input.phase}.`,
        fields: [
          { name: "Fila", value: input.queueName, inline: true },
          { name: "Classificação", value: failures[0]?.classification ?? "partial", inline: true },
          { name: "Ocorrências", value: String(failures.length), inline: true },
          {
            name: "Amostra",
            value: failures
              .slice(0, 5)
              .map((failure) => `${failure.resourceType}:${failure.resourceId}`)
              .join("\n")
              .slice(0, 1000),
            inline: false,
          },
        ],
      });
      await this.cacheService.set(alertKey, true, ALERT_DEDUPE_TTL_SECONDS);
    }
  }

  async reportTerminalJobFailure<TJobData extends { manualFailureId?: string }>(input: {
    job: Job<TJobData>;
    marketplaceAccountId?: string | null;
    userId?: string | null;
    marketplace?: Marketplace | null;
    source: string;
    queueName: string;
    phase?: string | null;
    error: unknown;
    retryPayload?: Record<string, unknown> | null;
  }): Promise<void> {
    if (!this.shouldPersistTerminalFailure(input.job, input.error)) {
      return;
    }

    const failureResolution = this.classifyTerminalError(input.error);
    const { classification, retryable } = failureResolution;
    const message = this.errorMessage(input.error);
    const errorCode = this.errorCode(input.error);
    const resourceId = input.marketplaceAccountId ?? String(input.job.id ?? "unknown");
    const dedupeSubject = input.marketplaceAccountId ?? resourceId;

    await this.operationalSyncFailureService.upsert({
      dedupeKey: this.buildSystemicDedupeKey(
        input.queueName,
        dedupeSubject,
        input.phase ?? "job",
        classification,
      ),
      marketplaceAccountId: input.marketplaceAccountId ?? null,
      userId: input.userId ?? null,
      marketplace: input.marketplace ?? null,
      source: input.source,
      queueName: input.queueName,
      phase: input.phase ?? null,
      resourceType: "job",
      resourceId,
      classification,
      retryable,
      isSystemic: true,
      jobId: String(input.job.id ?? ""),
      lastErrorCode: errorCode,
      lastErrorMessage: message,
      retryPayload:
        ((input.retryPayload ?? (input.job.data as Record<string, unknown>)) as Prisma.InputJsonValue) ??
        null,
      metadata: buildSyncMetadata({
        attemptsMade: input.job.attemptsMade + 1,
        configuredAttempts: this.resolveMaxAttempts(input.job),
      }),
    });

    await this.syncEventService.recordSafe({
      marketplaceAccountId: input.marketplaceAccountId ?? null,
      userId: input.userId ?? null,
      marketplace: input.marketplace ?? null,
      source: input.source,
      queueName: input.queueName,
      eventType: SYNC_EVENT_TYPES.JOB_FAILED,
      phase: input.phase ?? null,
      status: SYNC_EVENT_STATUSES.FAILED,
      jobId: String(input.job.id ?? ""),
      attempt: input.job.attemptsMade + 1,
      message,
      metadata: buildSyncMetadata({
        classification,
        errorCode,
      }),
    });

    const alertKey = [
      "ops-systemic-alert",
      input.queueName,
      input.marketplaceAccountId ?? "unknown",
      classification,
    ].join(":");
    const alreadySent = await this.cacheService.get<boolean>(alertKey);
    if (!alreadySent) {
      await this.notificationService.sendDiscordAlert({
        channel: "critical",
        level: "critical",
        title: `Falha terminal em ${input.source}`,
        description: `A conta ${input.marketplaceAccountId ?? "n/a"} entrou em fila manual após esgotar o tratamento automático.`,
        fields: [
          { name: "Fila", value: input.queueName, inline: true },
          { name: "Classificação", value: classification, inline: true },
          { name: "Erro", value: message.slice(0, 1000), inline: false },
        ],
      });
      await this.cacheService.set(alertKey, true, ALERT_DEDUPE_TTL_SECONDS);
    }
  }

  async resolveManualFailureIfPresent(
    manualFailureId: string | undefined,
    note?: string,
  ): Promise<void> {
    if (!manualFailureId) {
      return;
    }
    await this.operationalSyncFailureService.markResolved([manualFailureId], null, note);
  }

  async resolveUnitFailures(input: {
    marketplaceAccountId: string;
    queueName: string;
    phase?: string | null;
    classification?: string;
    resourceType: string;
    resourceIds: string[];
    note: string;
  }): Promise<void> {
    const resourceIds = Array.from(new Set(input.resourceIds.filter(Boolean)));
    if (resourceIds.length === 0) {
      return;
    }

    await this.operationalSyncFailureService.markResolvedByResources({
      marketplaceAccountId: input.marketplaceAccountId,
      queueName: input.queueName,
      phase: input.phase,
      classification: input.classification,
      resourceType: input.resourceType,
      resourceIds,
      resolutionNote: input.note,
    });
  }

  private shouldPersistTerminalFailure<TJobData>(
    job: Job<TJobData>,
    error: unknown,
  ): boolean {
    if (error instanceof MlRateLimitError) {
      return false;
    }
    if (error instanceof UnrecoverableError) {
      return true;
    }
    return job.attemptsMade + 1 >= this.resolveMaxAttempts(job);
  }

  private resolveMaxAttempts<TJobData>(job: Job<TJobData>): number {
    if (typeof job.opts.attempts === "number" && job.opts.attempts > 0) {
      return job.opts.attempts;
    }
    return 1;
  }

  private classifyTerminalError(error: unknown): {
    classification: OperationalSyncFailureClassification;
    retryable: boolean;
  } {
    if (error instanceof MlRateLimitError) {
      return {
        classification: OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.RATE_LIMIT_TERMINAL,
        retryable: true,
      };
    }
    if (this.hasPrismaTransactionPressureCode(error)) {
      return {
        classification: OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.TRANSIENT_DATABASE,
        retryable: true,
      };
    }
    if (
      error instanceof Error &&
      /deadlock detected|could not serialize access|lock timeout|serialização dos snapshots/i.test(
        error.message,
      )
    ) {
      return {
        classification: OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.TRANSIENT_DATABASE,
        retryable: true,
      };
    }

    const marketplaceResolution = classifyMlFailureFromUnknown(error);
    if (marketplaceResolution.retryable) {
      return {
        classification: marketplaceResolution.classification,
        retryable: true,
      };
    }

    if (axios.isAxiosError(error)) {
      if (marketplaceResolution.statusCode === 429) {
        return {
          classification: OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.RATE_LIMIT_TERMINAL,
          retryable: true,
        };
      }
      return {
        classification: marketplaceResolution.classification,
        retryable: marketplaceResolution.retryable,
      };
    }
    if (error instanceof Error && /token|auth|permission|unauthor/i.test(error.message)) {
      return {
        classification: OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.AUTH_TERMINAL,
        retryable: false,
      };
    }
    if (error instanceof Error && /rate limit/i.test(error.message)) {
      return {
        classification: OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.RATE_LIMIT_TERMINAL,
        retryable: true,
      };
    }
    return {
      classification: OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.UNKNOWN_TERMINAL,
      retryable: false,
    };
  }

  private hasPrismaTransactionPressureCode(error: unknown): boolean {
    const visited = new Set<object>();
    let current: unknown = error;
    for (let depth = 0; depth < 8; depth += 1) {
      if (!current || typeof current !== "object" || visited.has(current)) {
        return false;
      }
      visited.add(current);
      const code = Reflect.get(current, "code");
      if (code === "P2028" || code === "P2034") return true;
      current = Reflect.get(current, "cause");
    }
    return false;
  }

  private errorMessage(error: unknown): string {
    if (axios.isAxiosError(error)) {
      const body = error.response?.data;
      if (typeof body === "string" && body.trim()) {
        return body;
      }
      if (body) {
        return JSON.stringify(body);
      }
      return error.message;
    }
    if (error instanceof Error) {
      return error.message;
    }
    return String(error);
  }

  private errorCode(error: unknown): string | null {
    if (axios.isAxiosError(error)) {
      return error.response?.status ? String(error.response.status) : error.code ?? null;
    }
    return null;
  }

  private buildUnitDedupeKey(
    queueName: string,
    marketplaceAccountId: string,
    phase: string,
    resourceType: string,
    resourceId: string,
    classification: string,
  ): string {
    return [
      "unit",
      queueName,
      marketplaceAccountId,
      phase,
      resourceType,
      resourceId,
      classification,
    ].join(":");
  }

  private buildSystemicDedupeKey(
    queueName: string,
    marketplaceAccountId: string,
    phase: string,
    classification: string,
  ): string {
    return ["system", queueName, marketplaceAccountId, phase, classification].join(":");
  }
}

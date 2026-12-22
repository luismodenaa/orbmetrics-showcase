import { Injectable, Logger } from "@nestjs/common";
import { Marketplace, Prisma } from "@prisma/client";
import { CacheService } from "../cache/cache.service";
import { NotificationService } from "../notifications/notification.service";
import { SYNC_QUEUES } from "../sync/sync-queue-names";
import { SyncEventService } from "../sync-events/sync-event.service";
import { UsersService } from "../users/users.service";

const OPERATIONAL_EVENT_TYPES = {
  USER_REGISTERED: "user_registered",
  MARKETPLACE_CONNECTED: "marketplace_connected",
  ONBOARDING_CORE_REQUESTED: "onboarding_core_requested",
  ONBOARDING_HISTORY_COMPLETED: "onboarding_history_completed",
  RECONCILE_RUN_SUMMARY: "reconcile_run_summary",
  RECONCILE_BACKPRESSURE_SKIPPED: "reconcile_backpressure_skipped",
  SCHEDULER_FAILED: "scheduler_failed",
  CRITICAL_INTEGRATION_FAILURE: "critical_integration_failure",
} as const;

type UserSnapshot = {
  id: string;
  name: string | null;
  email: string | null;
};

type AlertField = {
  name: string;
  value: string;
  inline?: boolean;
};

function compactObject(
  value: Record<string, unknown>,
): Prisma.InputJsonValue | undefined {
  const entries = Object.entries(value).filter(([, current]) => current !== undefined);
  return entries.length > 0
    ? (Object.fromEntries(entries) as Prisma.InputJsonValue)
    : undefined;
}

function marketplaceLabel(marketplace: Marketplace): string {
  return marketplace.replace(/_/g, " ");
}

function schedulerLabel(schedulerName: string): string {
  return schedulerName
    .replace(/^scheduler\./, "")
    .replace(/\./g, " / ");
}

function pushField(
  fields: AlertField[],
  name: string,
  value: string | number | null | undefined,
  inline = true,
): void {
  if (value === null || value === undefined || value === "") return;
  fields.push({ name, value: String(value), inline });
}

@Injectable()
export class OperationalEventsService {
  private readonly logger = new Logger(OperationalEventsService.name);

  constructor(
    private readonly cacheService: CacheService,
    private readonly notificationService: NotificationService,
    private readonly syncEventService: SyncEventService,
    private readonly usersService: UsersService,
  ) {}

  async userRegistered(input: { userId: string }): Promise<void> {
    const user = await this.resolveUser(input.userId);
    const fields = this.buildUserFields(user);

    await this.emit({
      syncEvent: {
        userId: input.userId,
        source: "auth",
        eventType: OPERATIONAL_EVENT_TYPES.USER_REGISTERED,
        status: "completed",
        message: "Cadastro confirmado com sucesso",
        metadata: compactObject({
          userName: user?.name ?? null,
          userEmail: user?.email ?? null,
        }),
      },
      discord: {
        channel: "users",
        level: "info",
        title: "Novo cadastro confirmado",
        description: "Um novo usuário confirmou o cadastro e concluiu a ativação da conta.",
        fields,
      },
    });
  }

  async marketplaceConnected(input: {
    userId: string;
    marketplaceAccountId: string;
    marketplace: Marketplace;
    sellerName?: string | null;
    isNew: boolean;
  }): Promise<void> {
    const user = await this.resolveUser(input.userId);
    const fields = this.buildUserFields(user);
    pushField(fields, "Marketplace", marketplaceLabel(input.marketplace));
    pushField(fields, "MarketplaceAccountId", input.marketplaceAccountId);
    pushField(fields, "Seller", input.sellerName ?? null);
    pushField(fields, "Tipo", input.isNew ? "nova_conexao" : "reconexao");

    await this.emit({
      syncEvent: {
        userId: input.userId,
        marketplaceAccountId: input.marketplaceAccountId,
        marketplace: input.marketplace,
        source: "auth",
        eventType: OPERATIONAL_EVENT_TYPES.MARKETPLACE_CONNECTED,
        status: "completed",
        message: input.isNew
          ? "Marketplace conectado pela primeira vez"
          : "Marketplace reconectado",
        metadata: compactObject({
          userName: user?.name ?? null,
          userEmail: user?.email ?? null,
          sellerName: input.sellerName ?? null,
          isNew: input.isNew,
        }),
      },
      discord: {
        channel: "users",
        level: "info",
        title: input.isNew ? "Marketplace conectado" : "Marketplace reconectado",
        description: `Conexao com ${marketplaceLabel(input.marketplace)} concluida com sucesso.`,
        fields,
      },
    });
  }

  async onboardingCoreRequested(input: {
    userId: string;
    marketplaceAccountId: string;
    marketplace: Marketplace;
    sellerName?: string | null;
  }): Promise<void> {
    const user = await this.resolveUser(input.userId);
    const fields = this.buildUserFields(user);
    pushField(fields, "Marketplace", marketplaceLabel(input.marketplace));
    pushField(fields, "MarketplaceAccountId", input.marketplaceAccountId);
    pushField(fields, "Seller", input.sellerName ?? null);

    await this.emit({
      syncEvent: {
        userId: input.userId,
        marketplaceAccountId: input.marketplaceAccountId,
        marketplace: input.marketplace,
        source: "onboarding",
        queueName: SYNC_QUEUES.ONBOARDING_CORE,
        eventType: OPERATIONAL_EVENT_TYPES.ONBOARDING_CORE_REQUESTED,
        status: "completed",
        message: "Onboarding inicial enfileirado",
        metadata: compactObject({
          userName: user?.name ?? null,
          userEmail: user?.email ?? null,
          sellerName: input.sellerName ?? null,
        }),
      },
      discord: {
        channel: "workers",
        level: "info",
        title: "Onboarding inicial enfileirado",
        description: "A configuracao fiscal liberou o onboarding historico inicial da conta.",
        fields,
      },
    });
  }

  async onboardingHistoryCompleted(input: {
    userId: string;
    marketplaceAccountId: string;
    marketplace: Marketplace;
    sellerName?: string | null;
    queueName: string;
  }): Promise<void> {
    const user = await this.resolveUser(input.userId);
    const fields = this.buildUserFields(user);
    pushField(fields, "Marketplace", marketplaceLabel(input.marketplace));
    pushField(fields, "MarketplaceAccountId", input.marketplaceAccountId);
    pushField(fields, "Seller", input.sellerName ?? null);
    pushField(fields, "Fila", input.queueName);

    await this.emit({
      syncEvent: {
        userId: input.userId,
        marketplaceAccountId: input.marketplaceAccountId,
        marketplace: input.marketplace,
        source: "onboarding",
        queueName: input.queueName,
        eventType: OPERATIONAL_EVENT_TYPES.ONBOARDING_HISTORY_COMPLETED,
        status: "completed",
        message: "Onboarding historico concluido",
        metadata: compactObject({
          userName: user?.name ?? null,
          userEmail: user?.email ?? null,
          sellerName: input.sellerName ?? null,
        }),
      },
      discord: {
        channel: "workers",
        level: "info",
        title: "Onboarding finalizado",
        description: "A conta concluiu o fluxo historico completo e atingiu history_done.",
        fields,
      },
      dedupe: {
        key: `onboarding-history-completed:${input.marketplaceAccountId}`,
        ttlSeconds: 6 * 60 * 60,
      },
    });
  }

  async reconcileRunSummary(input: {
    schedulerName: string;
    queueName: string;
    jobsEnqueued: number;
    accountsEvaluated: number;
    slot?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const fields: AlertField[] = [];
    pushField(fields, "Scheduler", input.schedulerName);
    pushField(fields, "Fila", input.queueName);
    pushField(fields, "Contas avaliadas", input.accountsEvaluated);
    pushField(fields, "Jobs enfileirados", input.jobsEnqueued);
    pushField(fields, "Slot", input.slot);

    await this.emit({
      syncEvent: {
        source: "scheduler",
        queueName: input.queueName,
        eventType: OPERATIONAL_EVENT_TYPES.RECONCILE_RUN_SUMMARY,
        status: "completed",
        message: `${schedulerLabel(input.schedulerName)} executado com sucesso`,
        metadata: compactObject({
          schedulerName: input.schedulerName,
          queueName: input.queueName,
          jobsEnqueued: input.jobsEnqueued,
          accountsEvaluated: input.accountsEvaluated,
          slot: input.slot,
          ...input.metadata,
        }),
      },
      discord: {
        channel: "workers",
        level: "info",
        title: "Resumo de reconcile",
        description: `${schedulerLabel(input.schedulerName)} executado e jobs recorrentes enfileirados.`,
        fields,
      },
    });
  }

  async reconcileBackpressureSkipped(input: {
    schedulerName: string;
    queueName: string;
    pendingJobs: number;
    backpressureLimit?: number;
    slot?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const fields: AlertField[] = [];
    pushField(fields, "Scheduler", input.schedulerName);
    pushField(fields, "Fila", input.queueName);
    pushField(fields, "Pendentes", input.pendingJobs);
    pushField(fields, "Limite", input.backpressureLimit);
    pushField(fields, "Slot", input.slot);

    await this.emit({
      syncEvent: {
        source: "scheduler",
        queueName: input.queueName,
        eventType: OPERATIONAL_EVENT_TYPES.RECONCILE_BACKPRESSURE_SKIPPED,
        status: "skipped",
        message: `${schedulerLabel(input.schedulerName)} pulado por backpressure`,
        metadata: compactObject({
          schedulerName: input.schedulerName,
          queueName: input.queueName,
          pendingJobs: input.pendingJobs,
          backpressureLimit: input.backpressureLimit,
          slot: input.slot,
          ...input.metadata,
        }),
      },
      discord: {
        channel: "workers",
        level: "warning",
        title: "Scheduler pulado por backpressure",
        description: `${schedulerLabel(input.schedulerName)} nao enfileirou novos jobs por pressao na fila.`,
        fields,
      },
      dedupe: {
        key: `backpressure:${input.schedulerName}:${input.slot ?? "default"}`,
        ttlSeconds: 15 * 60,
      },
    });
  }

  async criticalSchedulerFailure(input: {
    schedulerName: string;
    jobId?: string;
    message: string;
  }): Promise<void> {
    const fields: AlertField[] = [];
    pushField(fields, "Scheduler", input.schedulerName);
    pushField(fields, "JobId", input.jobId ?? null);

    await this.emit({
      syncEvent: {
        source: "scheduler",
        queueName: SYNC_QUEUES.SCHEDULER,
        eventType: OPERATIONAL_EVENT_TYPES.SCHEDULER_FAILED,
        status: "failed",
        jobId: input.jobId ?? null,
        message: input.message,
        metadata: compactObject({
          schedulerName: input.schedulerName,
        }),
      },
      discord: {
        channel: "critical",
        level: "critical",
        title: "Falha critica no scheduler",
        description: input.message,
        fields,
      },
      dedupe: {
        key: `scheduler-failed:${input.schedulerName}:${input.message}`,
        ttlSeconds: 5 * 60,
      },
    });
  }

  async criticalIntegrationFailure(input: {
    source: string;
    message: string;
    queueName?: string | null;
    marketplaceAccountId?: string | null;
    userId?: string | null;
    metadata?: Record<string, unknown>;
    dedupeKey?: string;
    dedupeTtlSeconds?: number;
  }): Promise<void> {
    const fields: AlertField[] = [];
    pushField(fields, "Source", input.source);
    pushField(fields, "Fila", input.queueName ?? null);
    pushField(fields, "MarketplaceAccountId", input.marketplaceAccountId ?? null);
    pushField(fields, "UserId", input.userId ?? null);

    await this.emit({
      syncEvent: {
        source: input.source,
        queueName: input.queueName ?? null,
        marketplaceAccountId: input.marketplaceAccountId ?? null,
        userId: input.userId ?? null,
        eventType: OPERATIONAL_EVENT_TYPES.CRITICAL_INTEGRATION_FAILURE,
        status: "failed",
        message: input.message,
        metadata: compactObject(input.metadata ?? {}),
      },
      discord: {
        channel: "critical",
        level: "critical",
        title: "Falha critica operacional",
        description: input.message,
        fields,
      },
      dedupe: input.dedupeKey
        ? {
            key: input.dedupeKey,
            ttlSeconds: input.dedupeTtlSeconds ?? 5 * 60,
          }
        : undefined,
    });
  }

  private async emit(input: {
    syncEvent: {
      marketplaceAccountId?: string | null;
      userId?: string | null;
      marketplace?: Marketplace | null;
      source: string;
      queueName?: string | null;
      eventType: string;
      status: string;
      message: string;
      jobId?: string | null;
      metadata?: Prisma.InputJsonValue;
    };
    discord: {
      channel: "workers" | "users" | "critical";
      level: "info" | "warning" | "critical";
      title: string;
      description: string;
      fields: AlertField[];
    };
    dedupe?: {
      key: string;
      ttlSeconds: number;
    };
  }): Promise<void> {
    await this.syncEventService.recordSafe({
      marketplaceAccountId: input.syncEvent.marketplaceAccountId ?? null,
      userId: input.syncEvent.userId ?? null,
      marketplace: input.syncEvent.marketplace ?? null,
      source: input.syncEvent.source,
      queueName: input.syncEvent.queueName ?? null,
      eventType: input.syncEvent.eventType,
      status: input.syncEvent.status,
      message: input.syncEvent.message,
      jobId: input.syncEvent.jobId ?? null,
      metadata: input.syncEvent.metadata ?? undefined,
    });

    if (input.dedupe) {
      const shouldSend = await this.shouldSendAlert(
        input.dedupe.key,
        input.dedupe.ttlSeconds,
      );
      if (!shouldSend) return;
    }

    try {
      await this.notificationService.sendDiscordAlert({
        channel: input.discord.channel,
        level: input.discord.level,
        title: input.discord.title,
        description: input.discord.description,
        fields: input.discord.fields,
      });
    } catch (error) {
      this.logger.warn(
        `Falha ao emitir evento operacional ${input.syncEvent.eventType}: ${String(error)}`,
      );
    }
  }

  private async shouldSendAlert(
    dedupeKey: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    try {
      return await this.cacheService.setIfAbsentRaw(
        `ops-alert:${dedupeKey}`,
        "1",
        ttlSeconds,
      );
    } catch (error) {
      this.logger.warn(
        `Falha ao aplicar dedupe para evento operacional ${dedupeKey}: ${String(error)}`,
      );
      return true;
    }
  }

  private buildUserFields(user: UserSnapshot | null): AlertField[] {
    const fields: AlertField[] = [];
    pushField(fields, "UserId", user?.id ?? null);
    pushField(fields, "Usuario", user?.name ?? null);
    pushField(fields, "Email", user?.email ?? null, false);
    return fields;
  }

  private async resolveUser(userId: string): Promise<UserSnapshot | null> {
    try {
      const user = await this.usersService.findById(userId);
      if (!user) return null;
      return {
        id: user.id,
        name: user.name,
        email: user.email,
      };
    } catch (error) {
      this.logger.warn(`Falha ao resolver usuario ${userId}: ${String(error)}`);
      return { id: userId, name: null, email: null };
    }
  }
}

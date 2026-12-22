import { IOperationalMcpService } from "../interfaces/i-operational-mcp.service";
import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  IOperationalRedisRepository,
  OPERATIONAL_REDIS_REPOSITORY,
} from "../interfaces/i-operational-redis.repository";
import {
  IOperationalMcpRepository,
  OPERATIONAL_MCP_REPOSITORY,
} from "../interfaces/i-operational-mcp.repository";
import { Marketplace, MarketplaceAccountActionRequiredReason } from "@prisma/client";
import {
  safeOperationalId,
  safeOperationalState,
  safeOperationalPhase,
  safeOperationalVersion,
  safeOperationalService,
  safeOperationalTime,
  safeOperationalQueue,
  safeOperationalClassification,
} from "../helpers/safe-output";

type AccountFilter = { userId?: string; marketplaceAccountId?: string };
function accountFilter(input: unknown): AccountFilter {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.getPrototypeOf(input) !== Object.prototype ||
    Object.getOwnPropertySymbols(input).length
  ) {
    throw new Error("Invalid input");
  }
  if (
    Object.values(Object.getOwnPropertyDescriptors(input)).some(
      (d) => !("value" in d) || !d.enumerable,
    )
  ) {
    throw new Error("Invalid input");
  }
  const data = input as Record<string, unknown>;
  const keys = Object.keys(data);
  if (
    keys.length !== 1 ||
    !["userId", "marketplaceAccountId"].includes(keys[0]) ||
    typeof data[keys[0]] !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(data[keys[0]] as string)
  ) {
    throw new Error("Invalid input");
  }
  return { [keys[0]]: data[keys[0]] };
}

@Injectable()
export class OperationalMcpService implements IOperationalMcpService {
  private inFlight = false;
  constructor(
    @Inject(OPERATIONAL_MCP_REPOSITORY) private readonly repository: IOperationalMcpRepository,
    @Optional()
    @Inject(OPERATIONAL_REDIS_REPOSITORY)
    private readonly redis?: IOperationalRedisRepository,
  ) {}

  async accountDiagnostic(input: unknown, now = new Date()) {
    const filter = accountFilter(input); // Always reject invalid input before touching the repository.
    const period = {
      from: new Date(now.getTime() - 86_400_000).toISOString(),
      to: now.toISOString(),
    };
    if (this.inFlight) {
      return {
        observedAt: now.toISOString(),
        period,
        sources: ["MarketplaceAccount"],
        status: "unavailable",
        facts: [],
        hypotheses: [],
        nextSteps: [],
        data: [],
        reason: "BUSY",
      };
    }
    this.inFlight = true;
    try {
      const rows = await this.repository.accounts(filter, {
        from: new Date(period.from),
        to: new Date(period.to),
      });
      const data = rows.slice(0, 50).map((row) => ({
        id: safeOperationalId(row.id),
        marketplace: Object.values(Marketplace).includes(row.marketplace) ? row.marketplace : null,
        isActive: typeof row.isActive === "boolean" ? row.isActive : null,
        billingSuspendedAt: safeOperationalTime(row.billingSuspendedAt),
        tokenStatus: ["healthy", "invalid", "unknown"].includes(row.tokenStatus)
          ? row.tokenStatus
          : null,
        syncStatus: safeOperationalState(row.syncStatus),
        lastSyncAt: safeOperationalTime(row.lastSyncAt),
        lastSuccessfulSyncAt: null,
        actionRequiredReason: Object.values(MarketplaceAccountActionRequiredReason).includes(
          row.actionRequiredReason,
        )
          ? row.actionRequiredReason
          : null,
        latestOperationalFailure: row.operationalSyncFailures?.[0]
          ? {
              classification: safeOperationalClassification(
                row.operationalSyncFailures[0].classification,
              ),
              status: safeOperationalState(row.operationalSyncFailures[0].status),
              queueName: safeOperationalQueue(row.operationalSyncFailures[0].queueName),
              phase: safeOperationalPhase(row.operationalSyncFailures[0].phase),
              lastSeenAt: safeOperationalTime(row.operationalSyncFailures[0].lastSeenAt),
            }
          : null,
        onboarding: row.onboardingState && {
          status: safeOperationalState(row.onboardingState.status),
          currentPhase: safeOperationalPhase(row.onboardingState.currentPhase),
          lastCheckpointAt: safeOperationalTime(row.onboardingState.lastCheckpointAt),
        },
      }));
      return {
        observedAt: now.toISOString(),
        period,
        sources: ["MarketplaceAccount", "MarketplaceOnboardingState", "OperationalSyncFailure"],
        status: "unknown",
        facts: data.length ? [`${data.length} contas observadas pelo identificador exato.`] : [],
        hypotheses: [],
        nextSteps: data.some((row) => row.tokenStatus === "invalid")
          ? [
              "Confirme a necessidade de reconexão da conta com o usuário; nenhuma ação foi executada.",
            ]
          : data.length
            ? ["Consulte integration_timeline usando a conta exata para correlacionar tentativas."]
            : [],
        limitations: [
          "lastSyncAt não comprova último sync bem-sucedido; lastSuccessfulSyncAt permanece desconhecido.",
        ],
        data,
        truncated: rows.length > 50,
      };
    } catch {
      return {
        observedAt: now.toISOString(),
        period,
        sources: ["MarketplaceAccount"],
        status: "unavailable",
        facts: [],
        hypotheses: [],
        nextSteps: [],
        data: [],
        reason: "DATABASE_UNAVAILABLE",
      };
    } finally {
      this.inFlight = false;
    }
  }

  async systemHealth(now = new Date()) {
    const from = new Date(now.getTime() - 86_400_000);
    const period = { from: from.toISOString(), to: now.toISOString() };
    if (this.inFlight) {
      return {
        observedAt: now.toISOString(),
        period,
        sources: ["WorkerHeartbeat"],
        status: "unavailable",
        facts: [],
        hypotheses: [],
        nextSteps: [],
        data: { database: "unknown", api: "unknown", redis: "unknown" },
        reason: "BUSY",
      };
    }
    this.inFlight = true;
    let redisCheck: Awaited<ReturnType<IOperationalRedisRepository["ping"]>> | undefined;
    let redisState = "unknown";
    try {
      redisCheck = await this.redis?.ping(now);
      redisState = redisCheck?.status ?? "unknown";
      const rows = await this.repository.recentHeartbeats(from, now);
      return {
        observedAt: now.toISOString(),
        period,
        sources: ["WorkerHeartbeat", ...(redisCheck ? ["Redis"] : [])],
        status: "unknown",
        facts: [
          "Consulta controlada de leitura no PostgreSQL concluída.",
          `${Math.min(rows.length, 50)} sinais de processo observados; isso não comprova saúde da API.`,
          ...(redisState === "healthy"
            ? ["Redis respondeu ao PING; isso não comprova processamento das filas."]
            : []),
        ],
        hypotheses: [],
        nextSteps: [
          "Confirme papéis e tolerâncias dos processos antes de classificar ausência de heartbeat.",
        ],
        data: {
          database: "healthy",
          api: "unknown",
          redis: redisState,
          redisCheck,
          heartbeats: rows.slice(0, 50).map((row) => ({
            serviceName: safeOperationalService(row.serviceName),
            status: safeOperationalState(row.status),
            serviceVersion: safeOperationalVersion(row.serviceVersion),
            lastHeartbeatAt: safeOperationalTime(row.lastHeartbeatAt),
          })),
          truncated: rows.length > 50,
        },
      };
    } catch {
      return {
        observedAt: now.toISOString(),
        period,
        sources: ["WorkerHeartbeat", ...(redisCheck ? ["Redis"] : [])],
        status: "unavailable",
        facts: [],
        hypotheses: [],
        nextSteps: [],
        data: { database: "unavailable", api: "unknown", redis: redisState, redisCheck },
        reason: "DATABASE_UNAVAILABLE",
      };
    } finally {
      this.inFlight = false;
    }
  }
}

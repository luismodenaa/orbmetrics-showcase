import * as assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { MaintenanceScheduler } from "@orbmetrics/workers/sync/schedulers/maintenance.scheduler";

// Cenário focado da retenção de auditoria do customer MCP: somente a purga MCP atinge o limite de lotes.
// Os demais serviços são neutros; nenhum scheduler, fila ou banco real é iniciado.

const originalBatchSize = process.env.OBSERVABILITY_PURGE_BATCH_SIZE;
const originalMaxBatches = process.env.OBSERVABILITY_PURGE_MAX_BATCHES;

afterEach(() => {
  restoreEnv("OBSERVABILITY_PURGE_BATCH_SIZE", originalBatchSize);
  restoreEnv("OBSERVABILITY_PURGE_MAX_BATCHES", originalMaxBatches);
});

const neutral = (key: string) => async () => ({ [key]: 0, [`${key}LimitReached`]: false });

it("reporta o limite de lotes da auditoria MCP e avisa que o backlog continua na próxima execução", async () => {
  process.env.OBSERVABILITY_PURGE_BATCH_SIZE = "7";
  process.env.OBSERVABILITY_PURGE_MAX_BATCHES = "2";
  const mcpCalls: Array<[number, number]> = [];
  const warnings: string[] = [];
  // The constructor takes 16 collaborators; cleanupAuditLogs only reads the audit services assigned below.
  // Unused collaborators are typed as `never`, so any call that reaches them fails loudly.
  const unused = undefined as never;
  const scheduler = new MaintenanceScheduler(
    unused, unused, unused, unused, unused, unused, unused, unused,
    unused, unused, unused, unused, unused, unused, unused, unused,
  );
  Object.assign(scheduler as object, {
    logger: { log: () => undefined, warn: (message: string) => warnings.push(message) },
    marketplaceAuditLogService: {
      purgeExpiredLogs: async () => ({ webhookLogsDeleted: 0, apiExchangeLogsDeleted: 0, marketplaceAuditPurgeLimitReached: false }),
    },
    privacyAuditService: {
      purgeExpiredRequests: async () => ({ privacyRequestsDeleted: 0, privacyRequestPurgeLimitReached: false }),
      purgeExpiredCookieConsentData: async () => ({ cookieConsentRecordsDeleted: 0, cookieConsentPurgeLimitReached: false }),
    },
    auditEventService: { purgeExpired: neutral("auditEvents") },
    syncEventService: { purgeExpired: neutral("syncEvents") },
    schedulerExecutionService: { purgeExpired: neutral("schedulerExecutions") },
    workerJobExecutionService: { purgeExpired: neutral("jobExecutions") },
    workerHeartbeatService: { purgeExpired: neutral("heartbeats") },
    webPushRepository: {
      purgeExpired: async () => 0,
      purgeInactiveSubscriptions: async () => 0,
      purgeStaleInstallations: async () => 0,
    },
    notificationService: { purgeExpiredHidden: async () => 0 },
    salesDigestReportRepository: { purgeExpired: async () => 0 },
    mcpAuditService: {
      purgeExpired: async (batchSize: number, maxBatches: number) => {
        mcpCalls.push([batchSize, maxBatches]);
        return { mcpAuditEventsDeleted: 14, mcpAuditPurgeLimitReached: true };
      },
    },
  });

  const result = await scheduler.cleanupAuditLogs();
  const summary = result.metadata as Record<string, unknown>;

  assert.deepEqual(mcpCalls, [[7, 2]], "the MCP purge receives the configured batch size and limit");
  assert.equal(summary.mcpAuditEventsDeleted, 14, "deleted MCP audit rows are part of the run summary");
  assert.equal(result.status, "completed");
  assert.equal(summary.mcpAuditPurgeLimitReached, true, "the MCP limit flag is reported to the run");
  assert.ok(
    warnings.some((message) => message.includes("limite de lotes atingido")),
    "the scheduler warns that the backlog continues on the next run",
  );
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, it } from "node:test";
import { SCHEDULER_DEFINITIONS } from "@orbmetrics/core";
import { MaintenanceScheduler } from "@orbmetrics/workers/sync/schedulers/maintenance.scheduler";

const originalBatchSize = process.env.OBSERVABILITY_PURGE_BATCH_SIZE;
const originalMaxBatches = process.env.OBSERVABILITY_PURGE_MAX_BATCHES;
const repositoryRoot = resolve(__dirname, "../../../../..");

afterEach(() => {
  restoreEnv("OBSERVABILITY_PURGE_BATCH_SIZE", originalBatchSize);
  restoreEnv("OBSERVABILITY_PURGE_MAX_BATCHES", originalMaxBatches);
});

describe("observability purge capacity", () => {
  it("executa a limpeza a cada hora fora dos minutos de maior carga", () => {
    const definition = SCHEDULER_DEFINITIONS.find(
      ({ name }) => name === "scheduler.audit.logs.cleanup",
    );

    assert.ok(definition);
    assert.equal(definition.expectedIntervalSeconds, 60 * 60);
    assert.deepEqual(definition.defaultPatterns, ["37 * * * *"]);
  });

  it("migra somente a agenda diária padrão já persistida", () => {
    const migration = readFileSync(
      resolve(
        repositoryRoot,
        "core/prisma/migrations/20260903223000_increase_observability_cleanup_frequency/migration.sql",
      ),
      "utf8",
    );

    assert.match(
      migration,
      /"schedulerName" = 'scheduler\.audit\.logs\.cleanup'/,
    );
    assert.match(migration, /"patterns" = ARRAY\['0 2 \* \* \*'\]::TEXT\[\]/);
    assert.match(
      migration,
      /SET[\s\S]*"patterns" = ARRAY\['37 \* \* \* \*'\]::TEXT\[\]/,
    );
  });

  it("limita cada categoria a dez lotes pequenos por execução", async () => {
    delete process.env.OBSERVABILITY_PURGE_BATCH_SIZE;
    delete process.env.OBSERVABILITY_PURGE_MAX_BATCHES;
    const purgeCalls: Array<[string, number, number]> = [];
    const scheduler = Object.create(
      MaintenanceScheduler.prototype,
    ) as MaintenanceScheduler;
    const purge = <T>(label: string, result: T) =>
      async (batchSize: number, maxBatches: number): Promise<T> => {
        purgeCalls.push([label, batchSize, maxBatches]);
        return result;
      };
    Object.assign(scheduler as object, {
      logger: { log: () => undefined, warn: () => undefined },
      marketplaceAuditLogService: {
        purgeExpiredLogs: purge("marketplace", {
          webhookLogsDeleted: 0,
          apiExchangeLogsDeleted: 0,
          marketplaceAuditPurgeLimitReached: false,
        }),
      },
      privacyAuditService: {
        purgeExpiredRequests: purge("privacy", {
          privacyRequestsDeleted: 0,
          privacyRequestPurgeLimitReached: false,
        }),
        purgeExpiredCookieConsentData: purge("cookies", {
          cookieConsentRecordsDeleted: 0,
          cookieConsentPurgeLimitReached: false,
        }),
      },
      auditEventService: {
        purgeExpired: purge("audit", {
          auditEventsDeleted: 0,
          auditPurgeLimitReached: false,
        }),
      },
      syncEventService: {
        purgeExpired: purge("sync", {
          syncEventsDeleted: 0,
          syncPurgeLimitReached: false,
        }),
      },
      schedulerExecutionService: {
        purgeExpired: purge("scheduler", {
          schedulerExecutionsDeleted: 0,
          schedulerPurgeLimitReached: false,
        }),
      },
      workerJobExecutionService: {
        purgeExpired: purge("jobs", {
          jobExecutionsDeleted: 0,
          jobPurgeLimitReached: false,
        }),
      },
      workerHeartbeatService: {
        purgeExpired: purge("heartbeat", {
          workerHeartbeatsDeleted: 0,
          heartbeatPurgeLimitReached: false,
        }),
      },
      webPushRepository: {
        purgeExpired: async () => 0,
        purgeInactiveSubscriptions: async () => 0,
        purgeStaleInstallations: async () => 0,
      },
      notificationService: { purgeExpiredHidden: async () => 0 },
      salesDigestReportRepository: { purgeExpired: async () => 0 },
      mcpAuditService: {
        purgeExpired: purge("mcp-audit", {
          mcpAuditEventsDeleted: 0,
          mcpAuditPurgeLimitReached: false,
        }),
      },
    });

    await scheduler.cleanupAuditLogs();

    assert.equal(purgeCalls.length, 9);
    assert.ok(
      purgeCalls.every(([, batchSize, maxBatches]) =>
        batchSize === 500 && maxBatches === 10,
      ),
    );
  });
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

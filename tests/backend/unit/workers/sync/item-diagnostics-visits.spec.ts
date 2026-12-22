import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { MlRateLimitError } from "@orbmetrics/core";
import { ItemVisitsSyncService } from "@orbmetrics/workers/sync/services/item-visits-sync.service";
import { ReconcileScheduler } from "@orbmetrics/workers/sync/schedulers/reconcile.scheduler";
import { ItemVisitsQueueService } from "@orbmetrics/workers/sync/services/item-visits-queue.service";
import { ItemVisitsRefreshProcessor } from "@orbmetrics/workers/sync/processors/item-visits-refresh.processor";
import { SCHEDULER_DEFINITIONS } from "@orbmetrics/core/sync/scheduler-definitions";
import { readVisitBudget } from "@orbmetrics/workers/sync/sync-timing.config";

const accountId = "account-1";
const prefix = `item-visits:diagnostics:${accountId}`;
const scheduled = {
  marketplaceAccountId: accountId,
  marketplace: Marketplace.MERCADO_LIVRE,
  mode: "closed_day" as const,
  scanRunKey: "2026-10-20T14",
  scanDayKey: "2026-10-20",
  remainingBudget: 10,
  dailyLimit: 10,
};

function fixture(itemIds = ["MLB-1", "MLB-2"], options: {
  accountAvailable?: boolean;
  userAvailable?: boolean;
  accountActive?: boolean;
  wrongItemIdentity?: boolean;
  emptyItem?: string;
  includeEnding?: boolean;
} = {}) {
  const values = new Map<string, string | number>();
  const collection: { current: { coverageStartDate: Date; cursor: string | null } | null } = {
    current: { coverageStartDate: new Date("2026-10-10T00:00:00.000Z"), cursor: null },
  };
  const measured = new Map<string, Date>();
  const saved: Array<Array<{ externalId: string; date: Date; visits: number; measuredAt: Date | null }>> = [];
  const windows: Array<{ itemId: string; last: number; ending?: string; accountId: string }> = [];
  let omitDate: string | null = null;
  let rateLimited = false;
  let releaseFails = false;
  let providerStatus: number | undefined;
  let firstItemNotFound = false;
  const cache = {
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => { values.set(key, value); },
    setIfAbsentRaw: async (key: string, value: string) => {
      if (values.has(key)) return false;
      values.set(key, value);
      return true;
    },
    del: async (key: string) => { values.delete(key); },
    incr: async (key: string) => {
      const next = Number(values.get(key) ?? 0) + 1;
      values.set(key, next);
      return next;
    },
    expireIfMatchesRaw: async () => true,
    deleteIfMatchesRaw: async (key: string, owner: string) => {
      if (releaseFails) throw new Error("redis unavailable");
      if (values.get(key) === owner) values.delete(key);
      return true;
    },
    delPattern: async () => undefined,
  };
  const service = new ItemVisitsSyncService(
    { resolve: () => ({
      getValidToken: async () => "token",
      getItemVisitsTimeWindow: async (_token: string, ids: string[], params: { last: number; ending?: string }, requestAccountId: string) => {
        const itemId = ids[0];
        assert.ok(itemId);
        windows.push({ itemId, last: params.last, ending: params.ending, accountId: requestAccountId });
        if (rateLimited) throw new MlRateLimitError("visits");
        if (providerStatus) throw Object.assign(new Error("provider error"), { response: { status: providerStatus } });
        if (firstItemNotFound && ["MLB-1", "MLB-01"].includes(itemId)) {
          throw Object.assign(new Error("Item not found"), { response: { status: 404, data: { message: "Item not found" } } });
        }
        const ending = new Date(`${params.ending}T00:00:00.000Z`);
        if (options.emptyItem === itemId) return [{ externalId: itemId, results: [] }];
        return [{ externalId: options.wrongItemIdentity ? "MLB-OTHER" : itemId, results: Array.from({ length: params.last + Number(options.includeEnding ?? false) }, (_, index) => {
          const date = new Date(ending.getTime() - (params.last - index) * 86_400_000);
          return { date, visits: 12 };
        }).filter((point) => point.date.toISOString().slice(0, 10) !== omitDate) }];
      },
    }) } as never,
    { findById: async () => options.accountAvailable === false ? null : { userId: "user-1", isActive: options.accountActive ?? true } } as never,
    {
      getOrCreateItemVisitCollectionState: async (_account: string, start: Date) => {
        if (!collection.current) collection.current = { coverageStartDate: start, cursor: null };
        return collection.current;
      },
      updateItemVisitCollectionCursor: async (_account: string, cursor: string | null) => {
        if (collection.current) collection.current.cursor = cursor;
      },
      findActiveVisitScanPage: async (_account: string, cursor: string | null, limit: number) => {
        const remaining = itemIds.filter((id) => !cursor || id > cursor);
        const page = remaining.slice(0, limit);
        return { itemIds: page, nextCursor: remaining.length > limit ? page[page.length - 1] : null };
      },
    } as never,
    {
      findMeasuredItemVisitDates: async (_account: string, itemId: string, from: Date, to: Date) =>
        [...measured.entries()]
          .filter(([key, date]) => key.startsWith(`${itemId}:`) && date >= from && date <= to)
          .map(([, date]) => date),
      upsertItemVisits: async (rows: Array<{ externalId: string; date: Date; visits: number; measuredAt: Date | null }>) => {
        saved.push(rows);
        for (const row of rows) if (row.measuredAt) measured.set(`${row.externalId}:${row.date.toISOString()}`, row.date);
      },
    } as never,
    { findById: async () => options.userAvailable === false ? null : { timezone: "America/Sao_Paulo" } } as never,
    cache as never,
  );
  return {
    service, values, collection, saved, windows,
    omit: (date: string) => { omitDate = date; },
    rateLimit: (enabled: boolean) => { rateLimited = enabled; },
    releaseFailure: (enabled: boolean) => { releaseFails = enabled; },
    providerFailure: (status?: number) => { providerStatus = status; },
    itemNotFound: (enabled: boolean) => { firstItemNotFound = enabled; },
  };
}

describe("coleta limitada de visitas para diagnóstico", () => {
  it("valida o orçamento operacional", () => {
    assert.equal(readVisitBudget(undefined, 1_000, "BUDGET"), 1_000);
    assert.equal(readVisitBudget("", 1_000, "BUDGET"), 1_000);
    assert.equal(readVisitBudget("750", 1_000, "BUDGET"), 750);
    assert.throws(() => readVisitBudget("0", 1_000, "BUDGET"));
    assert.throws(() => readVisitBudget("10001", 1_000, "BUDGET"));
    assert.throws(() => readVisitBudget("1.5", 1_000, "BUDGET"));
  });
  it("mantém o agendamento local e distribui o orçamento sem duplicar top 50", async () => {
    const definition = SCHEDULER_DEFINITIONS.find((item) => item.name === "scheduler.item-visits.refresh");
    assert.deepEqual(definition?.defaultPatterns, ["30 11 * * *"]);
    assert.equal(definition?.timezone, "America/Sao_Paulo");
    const jobs: Array<{ remainingBudget: number; dailyLimit: number }> = [];
    let topItems = 0;
    let eligibleAccounts = [
      { id: "account-1", marketplace: Marketplace.MERCADO_LIVRE },
      { id: "account-2", marketplace: Marketplace.MERCADO_LIVRE },
    ];
    const scheduler = new ReconcileScheduler(
      { findSyncEligibleAccounts: async () => eligibleAccounts } as never,
      { reconcileRunSummary: async () => undefined, reconcileBackpressureSkipped: async () => undefined } as never,
      { enqueueItemRefresh: async () => { topItems++; }, enqueueDiagnosticScan: async (data: typeof jobs[number]) => { jobs.push(data); } } as never,
      {} as never,
      {} as never, {} as never, {} as never, {} as never,
      { getJobCounts: async () => ({ active: 0, waiting: 0, delayed: 0 }) } as never,
      {} as never, {} as never, {} as never, {} as never,
    );
    const result = await scheduler.scheduleItemVisitsRefresh();
    assert.equal(topItems, 0);
    assert.equal(result.jobsEnqueued, 2);
    assert.equal(jobs.reduce((total, job) => total + job.dailyLimit, 0), 1_000);
    assert.ok(jobs.every((job) => job.remainingBudget === job.dailyLimit));
    eligibleAccounts = [];
    assert.equal((await scheduler.scheduleItemVisitsRefresh()).jobsEnqueued, 0);
    eligibleAccounts = Array.from({ length: 1_001 }, (_, index) => ({
      id: `account-${index.toString().padStart(4, "0")}`,
      marketplace: Marketplace.MERCADO_LIVRE,
    }));
    assert.equal((await scheduler.scheduleItemVisitsRefresh()).jobsEnqueued, 1_000);
    assert.equal(jobs.slice(2).reduce((total, job) => total + job.dailyLimit, 0), 1_000);
  });

  it("deduplica raiz e continuação pelo dia e por lote", async () => {
    const jobs: Array<{ jobId?: string; attempts?: number }> = [];
    const queue = new ItemVisitsQueueService({ add: async (_name: string, _data: unknown, options: { jobId: string }) => { jobs.push(options); } } as never, {} as never);
    const params = { marketplaceAccountId: accountId, marketplace: Marketplace.MERCADO_LIVRE, mode: "closed_day" as const, runKey: "2026-10-20T14", dayKey: "2026-10-20", remainingBudget: 10, dailyLimit: 10 };
    await queue.enqueueDiagnosticScan(params);
    await queue.enqueueDiagnosticScan({ ...params, batchIndex: 1 });
    assert.equal(jobs[0]?.jobId, "item-visits-diagnostics-closed_day-account-1-2026-10-20-0");
    assert.equal(jobs[1]?.jobId, "item-visits-diagnostics-closed_day-account-1-2026-10-20-1");
    assert.equal(jobs[0]?.attempts, 3);
  });

  it("encadeia apenas enquanto houver catálogo e orçamento", async () => {
    const scans: unknown[] = [];
    const account = { id: accountId, userId: "user-1", isActive: true, actionRequiredReason: null, tokenStatus: "valid" };
    const processor = new ItemVisitsRefreshProcessor(
      { syncDiagnosticPage: async (params: { remainingBudget: number }) => ({ processed: 1, failures: [], targetDateKey: "2026-10-17", hasMore: true, requestsMade: params.remainingBudget === 0 ? undefined : 2 }) } as never,
      { enqueueDiagnosticScan: async (data: unknown) => { scans.push(data); } } as never,
      { checkHealth: async () => undefined } as never,
      { findById: async () => account } as never,
      { recordSafe: async () => undefined } as never,
      { resolveManualFailureIfPresent: async () => undefined } as never,
      {} as never,
    );
    const data = { marketplaceAccountId: accountId, marketplace: Marketplace.MERCADO_LIVRE, triggerSource: "diagnostics" as const, scanRunKey: scheduled.scanRunKey, scanDayKey: scheduled.scanDayKey, scanBatchIndex: 0, scanRemainingBudget: 3, scanDailyLimit: 3 };
    await processor.process({ data, id: "diagnostic-1", attemptsMade: 0 } as never);
    assert.deepEqual(scans, [{ marketplaceAccountId: accountId, marketplace: Marketplace.MERCADO_LIVRE, mode: "closed_day", runKey: scheduled.scanRunKey, dayKey: scheduled.scanDayKey, batchIndex: 1, remainingBudget: 1, dailyLimit: 3 }]);
    await processor.process({ data: { ...data, scanRemainingBudget: 2 }, id: "diagnostic-2", attemptsMade: 0 } as never);
    assert.equal(scans.length, 1);
    await processor.process({ data: { marketplaceAccountId: accountId, marketplace: Marketplace.MERCADO_LIVRE, triggerSource: "diagnostics", scanRunKey: scheduled.scanRunKey, scanDayKey: scheduled.scanDayKey, scanRemainingBudget: 3 }, id: "diagnostic-3", attemptsMade: 0 } as never);
    assert.deepEqual(scans[1], { marketplaceAccountId: accountId, marketplace: Marketplace.MERCADO_LIVRE, mode: "closed_day", runKey: scheduled.scanRunKey, dayKey: scheduled.scanDayKey, batchIndex: 1, remainingBudget: 1, dailyLimit: 0 });
    await processor.process({ data: { marketplaceAccountId: accountId, marketplace: Marketplace.MERCADO_LIVRE, triggerSource: "diagnostics", scanRunKey: scheduled.scanRunKey, scanDayKey: scheduled.scanDayKey }, id: "diagnostic-4", attemptsMade: 0 } as never);
    assert.equal(scans.length, 2);
  });

  it("busca vários dias por anúncio e retoma só os dias ainda não medidos", async (t) => {
    t.mock.method(Date, "now", () => new Date("2026-10-22T15:00:00.000Z").getTime());
    const state = fixture();
    const first = await state.service.syncDiagnosticPage(scheduled);
    assert.equal(first.processed, 2);
    assert.equal(first.hasMore, false);
    assert.deepEqual(state.windows.map(({ last, ending, accountId }) => ({ last, ending, accountId })), [
      { last: 8, ending: "2026-10-18", accountId },
      { last: 8, ending: "2026-10-18", accountId },
    ]);
    assert.equal(state.saved[0]?.length, 8);
    assert.ok(state.saved[0]?.every((row) => row.measuredAt instanceof Date));
    const next = await state.service.syncDiagnosticPage({ ...scheduled, scanRunKey: "2026-10-22T14", scanDayKey: "2026-10-22" });
    assert.equal(next.requestsMade, 2);
    assert.deepEqual(state.windows.slice(2).map(({ last }) => last), [2, 2]);
  });

  it("para no orçamento e retoma no dia seguinte a partir do cursor", async (t) => {
    let currentTime = "2026-10-20T15:00:00.000Z";
    t.mock.method(Date, "now", () => new Date(currentTime).getTime());
    const state = fixture(["MLB-1", "MLB-2", "MLB-3"]);
    const oneCall = { ...scheduled, remainingBudget: 1, dailyLimit: 1 };
    assert.equal((await state.service.syncDiagnosticPage(oneCall)).requestsMade, 1);
    assert.equal(state.collection.current?.cursor, "MLB-1");
    assert.equal((await state.service.syncDiagnosticPage(oneCall)).requestsMade, 0);
    assert.equal(state.windows.length, 1);
    currentTime = "2026-10-21T15:00:00.000Z";
    const nextDay = await state.service.syncDiagnosticPage({ ...oneCall, scanRunKey: "2026-10-21T14", scanDayKey: "2026-10-21" });
    assert.equal(nextDay.requestsMade, 1);
    assert.equal(state.windows[state.windows.length - 1]?.itemId, "MLB-2");
  });

  it("preserva 429 e grava só os dias válidos de respostas parciais", async (t) => {
    t.mock.method(Date, "now", () => new Date("2026-10-22T15:00:00.000Z").getTime());
    const state = fixture(["MLB-1", "MLB-2"]);
    state.rateLimit(true);
    await assert.rejects(state.service.syncDiagnosticPage(scheduled), MlRateLimitError);
    assert.equal(state.collection.current?.cursor, null);
    assert.equal(state.saved.length, 0);
    state.rateLimit(false);
    state.omit("2026-10-12");
    const result = await state.service.syncDiagnosticPage({ ...scheduled, scanRunKey: "2026-10-21T14", scanDayKey: "2026-10-21" });
    assert.equal(result.processed, 2);
    assert.equal(result.failures[0]?.retryable, true);
    assert.equal(result.failures[0]?.targetDateKey, "2026-10-12");
    assert.deepEqual(state.saved.map((rows) => rows.length), [8, 8]);
    assert.ok(state.saved.flat().every((row) => row.date.toISOString().slice(0, 10) !== "2026-10-12"));
    assert.equal(state.collection.current?.cursor, null);
    assert.deepEqual(state.windows.map(({ itemId }) => itemId), ["MLB-1", "MLB-1", "MLB-2"]);
    state.omit("");
    await state.service.syncDiagnosticPage({ ...scheduled, scanRunKey: "2026-10-21T14" });
    assert.deepEqual(state.windows.slice(-2).map(({ last }) => last), [7, 7]);
    assert.deepEqual(state.saved.slice(2).map((rows) => rows.map((row) => row.date.toISOString().slice(0, 10))), [
      ["2026-10-12"], ["2026-10-12"],
    ]);
  });

  it("não mascara 429 quando a liberação do lock falha", async () => {
    const state = fixture(["MLB-1"]);
    state.rateLimit(true);
    state.releaseFailure(true);
    await assert.rejects(state.service.syncDiagnosticPage(scheduled), MlRateLimitError);
    assert.equal(state.collection.current?.cursor, null);
  });

  it("passa por falhas individuais e as revisita na volta do catálogo", async () => {
    const state = fixture(["MLB-1", "MLB-2"]);
    state.providerFailure(502);
    const failed = await state.service.syncDiagnosticPage(scheduled);
    assert.equal(failed.hasMore, false);
    assert.equal(failed.failures.length, 2);
    assert.equal(state.collection.current?.cursor, null);
    state.providerFailure();
    assert.equal((await state.service.syncDiagnosticPage(scheduled)).processed, 2);
  });

  it("continua para a próxima página depois de 404 ou resposta vazia e exclui o dia de ending", async () => {
    const ids = Array.from({ length: 21 }, (_, index) => `MLB-${index.toString().padStart(2, "0")}`);
    const state = fixture(ids, { emptyItem: "MLB-00", includeEnding: true });
    state.itemNotFound(true);
    const first = await state.service.syncDiagnosticPage({ ...scheduled, remainingBudget: 30, dailyLimit: 30 });
    assert.equal(first.hasMore, true);
    assert.equal(first.processed, 18);
    assert.deepEqual(first.failures.map(({ classification }) => classification), ["transient_provider", "not_found"]);
    assert.equal(state.collection.current?.cursor, "MLB-19");
    assert.ok(state.saved.flat().every(({ date }) => date.toISOString().slice(0, 10) < "2026-10-18"));
    const next = await state.service.syncDiagnosticPage({ ...scheduled, remainingBudget: 10, dailyLimit: 30 });
    assert.equal(next.processed, 1);
    assert.equal(state.windows[state.windows.length - 1]?.itemId, "MLB-20");
  });

  it("não considera lacuna um dia já confirmado e omitido na nova resposta", async (t) => {
    t.mock.method(Date, "now", () => new Date("2026-10-22T15:00:00.000Z").getTime());
    const state = fixture(["MLB-1"]);
    state.omit("2026-10-12");
    await state.service.syncDiagnosticPage(scheduled);
    state.omit("2026-10-13");
    const recovered = await state.service.syncDiagnosticPage(scheduled);
    assert.deepEqual(recovered.failures, []);
    assert.deepEqual(state.saved[1]?.map(({ date }) => date.toISOString()), ["2026-10-12T00:00:00.000Z"]);
  });

  it("propaga falha de autenticação e não consulta conta inativa", async () => {
    const inactive = fixture(["MLB-1"], { accountActive: false });
    assert.equal((await inactive.service.syncDiagnosticPage(scheduled)).requestsMade, 0);
    const auth = fixture(["MLB-1", "MLB-2"]);
    auth.providerFailure(403);
    await assert.rejects(auth.service.syncDiagnosticPage(scheduled), /provider error/);
    assert.equal(auth.windows.length, 1);
    assert.equal(auth.collection.current?.cursor, null);
  });

  it("um anúncio inexistente não impede a coleta dos próximos", async () => {
    const state = fixture(["MLB-1", "MLB-2"]);
    state.itemNotFound(true);
    const result = await state.service.syncDiagnosticPage(scheduled);
    assert.equal(result.processed, 1);
    assert.equal(result.failures[0]?.classification, "not_found");
    assert.equal(state.windows[1]?.itemId, "MLB-2");
    assert.equal(state.collection.current?.cursor, null);
  });

  it("trata catálogo vazio, conta ausente e usuário sem timezone", async () => {
    const emptyCatalog = fixture([]);
    assert.equal((await emptyCatalog.service.syncDiagnosticPage(scheduled)).requestsMade, 0);
    assert.equal(emptyCatalog.collection.current?.cursor, null);
    const noAccount = fixture(["MLB-1"], { accountAvailable: false });
    assert.equal((await noAccount.service.syncDiagnosticPage(scheduled)).requestsMade, 0);
    const noUser = fixture(["MLB-1"], { userAvailable: false });
    assert.equal((await noUser.service.syncDiagnosticPage(scheduled)).requestsMade, 1);
    assert.equal((await noUser.service.syncDiagnosticPage({ ...scheduled, remainingBudget: 0 })).requestsMade, 0);
    assert.equal((await noUser.service.syncDiagnosticPage({ ...scheduled, dailyLimit: 0 })).requestsMade, 0);
  });

  it("limita a janela a 150 dias, parcela a escrita e exige identidade do anúncio", async () => {
    const oldState = fixture(["MLB-1"]);
    if (oldState.collection.current) oldState.collection.current.coverageStartDate = new Date("2026-01-01T00:00:00.000Z");
    assert.equal((await oldState.service.syncDiagnosticPage(scheduled)).requestsMade, 1);
    assert.equal(oldState.windows[0]?.last, 150);
    assert.deepEqual(oldState.saved.map((rows) => rows.length), [30, 30, 30, 30, 30]);
    const wrongIdentity = fixture(["MLB-1"], { wrongItemIdentity: true });
    const result = await wrongIdentity.service.syncDiagnosticPage(scheduled);
    assert.equal(result.processed, 0);
    assert.equal(result.failures[0]?.classification, "transient_provider");
    assert.equal(wrongIdentity.collection.current?.cursor, null);
  });

  it("começa na ativação e respeita o dia civil do vendedor", async () => {
    const state = fixture(["MLB-1"]);
    state.collection.current = null;
    const first = await state.service.syncDiagnosticPage(scheduled);
    assert.equal(first.requestsMade, 0);
    assert.equal(state.collection.current?.coverageStartDate.toISOString().slice(0, 10), "2026-10-20");
    const boundary = await state.service.syncDiagnosticPage({ ...scheduled, scanRunKey: "2026-10-12T02", scanDayKey: "2026-10-11" });
    assert.equal(boundary.targetDateKey, "2026-10-08");
    state.values.set(`${prefix}:lock`, "another-job");
    assert.equal((await state.service.syncDiagnosticPage(scheduled)).requestsMade, 0);
  });
});

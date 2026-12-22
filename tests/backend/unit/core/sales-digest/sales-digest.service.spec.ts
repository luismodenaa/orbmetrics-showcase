import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  NotificationDeliveryChannel,
  SalesDigestDeliveryStatus,
  SalesDigestSlot,
} from "@prisma/client";
import { SalesDigestService } from "@orbmetrics/core/sales-digest/sales-digest.service";

type Overrides = {
  accounts?: Record<string, unknown>[];
  user?: Record<string, unknown> | null;
  preferences?: Record<string, unknown> | null;
  report?: Record<string, unknown> | null;
  emailError?: Error;
  pushError?: Error;
  emailDeliveryStatus?: SalesDigestDeliveryStatus;
  pushDeliveryStatus?: SalesDigestDeliveryStatus;
  processing?: boolean;
  hasPushSubscription?: boolean;
  rows?: Record<string, unknown>[];
};

const originalWebPushEnabled = process.env.WEB_PUSH_ENABLED;

afterEach(() => {
  if (originalWebPushEnabled === undefined) delete process.env.WEB_PUSH_ENABLED;
  else process.env.WEB_PUSH_ENABLED = originalWebPushEnabled;
});

function createHarness(overrides: Overrides = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const record = <T>(method: string, result: T) => async (...args: unknown[]) => {
    calls.push({ method, args });
    return result;
  };
  const accounts = overrides.accounts ?? [{
    id: "account-1",
    isActive: true,
    marketplace: "MERCADO_LIVRE",
    sellerName: "Loja Principal",
    externalId: "seller-1",
  }];
  const user = overrides.user === undefined ? {
    id: "user-1",
    name: "Maria Silva",
    email: "maria@example.com",
    emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
    timezone: "America/Sao_Paulo",
  } : overrides.user;
  const preferences = overrides.preferences === undefined ? {
    salesDigestMorningEnabled: true,
    salesDigestEveningEnabled: true,
    salesDigestMorningEmailEnabled: true,
    salesDigestEveningEmailEnabled: true,
    salesDigestMorningPushEnabled: true,
    salesDigestEveningPushEnabled: true,
    notificationTone: "SERIOUS",
  } : overrides.preferences;
  const rows = overrides.rows ?? [{
    marketplaceAccountId: "account-1",
    marketplace: "MERCADO_LIVRE",
    revenue: 200,
    orders: 2,
    totalUnits: 3,
    cancelledOrders: 1,
    visits: 20,
    adSpend: 8,
    grossProfit: 70,
  }];
  let persistedReport: Record<string, unknown> | null = null;

  const snapshotRepository = {
    getDailyRevenue: record("getDailyRevenue", rows),
    getDashboardItemPerformanceForRanges: record(
      "getDashboardItemPerformanceForRanges",
      { current: { cmv: 50 }, previous: { cmv: 0 } },
    ),
    sumAdSpend: record("sumAdSpend", 12),
  };
  const orderRepository = {
    findConfirmedOrdersForMetrics: record("findConfirmedOrdersForMetrics", [{
      dateClosed: new Date("2026-08-20T15:00:00.000Z"),
      dateCreated: new Date("2026-08-20T14:00:00.000Z"),
      totalAmount: 80,
      orderItems: [{ unitPrice: 40, quantity: 2 }],
    }, {
      dateClosed: null,
      dateCreated: new Date("2026-08-20T18:00:00.000Z"),
      totalAmount: 25,
      orderItems: [],
    }]),
  };
  const notificationService = {
    sendEmailStrict: async (...args: unknown[]) => {
      calls.push({ method: "sendEmailStrict", args });
      if (overrides.emailError) throw overrides.emailError;
    },
    createPushOnlyOnce: async (...args: unknown[]) => {
      calls.push({ method: "createPushOnlyOnce", args });
      if (overrides.pushError) throw overrides.pushError;
    },
  };
  const usersRepository = { findById: record("findById", user) };
  const userPreferencesRepository = {
    findSalesDigestPreferencesByUserId: record("findPreferences", preferences),
    upsertSalesDigestPreferences: record("upsertPreferences", {
      salesDigestMorningEnabled: true,
      salesDigestEveningEnabled: true,
      salesDigestMorningEmailEnabled: false,
      salesDigestEveningEmailEnabled: false,
      salesDigestMorningPushEnabled: false,
      salesDigestEveningPushEnabled: false,
      notificationTone: "CASUAL",
    }),
    markDigestSentForSlot: record("markDigestSentForSlot", undefined),
  };
  const orderCostsQuery = {
    getDashboardCostsForRanges: record("getDashboardCostsForRanges", {
      current: { fees: 20, shipping: 10, accountTax: 5 },
      previous: { fees: 0, shipping: 0, accountTax: 0 },
    }),
  };
  const marketplaceAccountRepository = {
    findAllByUserId: record("findAllByUserId", accounts),
  };
  const reportRepository = {
    findByIdentity: record("findByIdentity", overrides.report ?? null),
    findByIdForUser: record("findByIdForUser", overrides.report ?? null),
    upsertReport: async (input: Record<string, unknown>) => {
      calls.push({ method: "upsertReport", args: [input] });
      persistedReport = {
        id: "report-1",
        generatedAt: new Date("2026-08-21T12:00:00.000Z"),
        ...input,
      };
      return persistedReport;
    },
    ensureDelivery: async (_reportId: string, channel: NotificationDeliveryChannel) => {
      calls.push({ method: "ensureDelivery", args: [_reportId, channel] });
      return {
        id: `delivery-${channel}`,
        status: channel === NotificationDeliveryChannel.EMAIL
          ? overrides.emailDeliveryStatus ?? SalesDigestDeliveryStatus.PENDING
          : overrides.pushDeliveryStatus ?? SalesDigestDeliveryStatus.PENDING,
      };
    },
    markDeliveryProcessing: record("markDeliveryProcessing", overrides.processing ?? true),
    markDeliverySent: record("markDeliverySent", undefined),
    markDeliverySkipped: record("markDeliverySkipped", undefined),
    markDeliveryFailed: record("markDeliveryFailed", undefined),
  };
  const webPushRepository = {
    hasActiveSubscription: record(
      "hasActiveSubscription",
      overrides.hasPushSubscription ?? true,
    ),
  };

  const service = new SalesDigestService(
    snapshotRepository as never,
    orderRepository as never,
    notificationService as never,
    usersRepository as never,
    userPreferencesRepository as never,
    orderCostsQuery as never,
    marketplaceAccountRepository as never,
    reportRepository as never,
    webPushRepository as never,
  );
  return { calls, service, getPersistedReport: () => persistedReport };
}

describe("SalesDigestService", () => {
  it("ignora usuário sem marketplace ativo antes de consultar preferências", async () => {
    const { calls, service } = createHarness({ accounts: [{ isActive: false }] });
    await service.processDigestJob("user-1", "morning");
    assert.equal(calls.some((call) => call.method === "findById"), false);
  });

  it("ignora usuário removido e inicializa preferências legadas sem enviar", async () => {
    const missing = createHarness({ user: null });
    await missing.service.processDigestJob("user-1", "morning");
    assert.equal(missing.calls.some((call) => call.method === "findPreferences"), true);

    const legacy = createHarness({ preferences: null });
    await legacy.service.processDigestJob("user-1", "morning");
    assert.equal(legacy.calls.some((call) => call.method === "upsertPreferences"), true);
    assert.equal(legacy.calls.some((call) => call.method === "upsertReport"), false);
  });

  it("respeita slot e canais desabilitados", async () => {
    const slotOff = createHarness({ preferences: {
      salesDigestMorningEnabled: false,
      salesDigestMorningEmailEnabled: true,
      salesDigestMorningPushEnabled: true,
      notificationTone: "SERIOUS",
    } });
    await slotOff.service.processDigestJob("user-1", "morning");
    assert.equal(slotOff.calls.some((call) => call.method === "upsertReport"), false);

    const channelsOff = createHarness({ preferences: {
      salesDigestEveningEnabled: true,
      salesDigestEveningEmailEnabled: false,
      salesDigestEveningPushEnabled: false,
      notificationTone: "CASUAL",
    } });
    await channelsOff.service.processDigestJob("user-1", "evening");
    assert.equal(channelsOff.calls.some((call) => call.method === "upsertReport"), false);
  });

  it("materializa digest matinal e entrega e-mail e Web Push uma única vez", async () => {
    process.env.WEB_PUSH_ENABLED = "true";
    const { calls, service, getPersistedReport } = createHarness();
    await service.processDigestJob("user-1", "morning", "run-1");

    const report = getPersistedReport()!;
    const payload = report.payload as Record<string, any>;
    assert.equal(report.slot, SalesDigestSlot.MORNING);
    assert.equal(payload.name, "Maria");
    assert.equal(payload.consolidated.contributionProfit, 115);
    assert.equal(payload.consolidated.grossProfit, 103);
    assert.equal(payload.accounts[0].label, "Loja Principal");
    assert.equal(payload.hourlyBuckets.reduce((sum: number, bucket: any) => sum + bucket.revenue, 0), 105);
    assert.equal(calls.some((call) => call.method === "sendEmailStrict"), true);
    assert.equal(calls.some((call) => call.method === "createPushOnlyOnce"), true);
    assert.equal(calls.some((call) => call.method === "markDigestSentForSlot"), true);
  });

  it("reutiliza relatório vespertino e pula entregas terminais", async () => {
    const payload = {
      slot: SalesDigestSlot.EVENING,
      reportDayKey: "2026-08-21",
      name: "Maria",
      reportDayLabel: "21/08/2026",
      tone: "SERIOUS",
      consolidated: { revenue: 0, orders: 0 },
      accounts: [],
      hourlyBuckets: [],
    };
    const report = {
      id: "existing",
      slot: SalesDigestSlot.EVENING,
      tone: "SERIOUS",
      payload,
      reportDayKey: "2026-08-21",
      timezone: "America/Sao_Paulo",
      generatedAt: new Date("2026-08-21T12:00:00.000Z"),
      expiresAt: new Date("2026-11-19T12:00:00.000Z"),
    };
    const { calls, service } = createHarness({
      report,
      emailDeliveryStatus: SalesDigestDeliveryStatus.SENT,
      pushDeliveryStatus: SalesDigestDeliveryStatus.SKIPPED,
    });
    await service.processDigestJob("user-1", "evening", "existing-run");
    assert.equal(calls.some((call) => call.method === "getDailyRevenue"), false);
    assert.equal(calls.some((call) => call.method === "sendEmailStrict"), false);
    assert.equal(calls.some((call) => call.method === "createPushOnlyOnce"), false);

    assert.deepEqual(await service.getReportForUser("user-1", "existing"), {
      id: "existing",
      slot: SalesDigestSlot.EVENING,
      reportDayKey: "2026-08-21",
      timezone: "America/Sao_Paulo",
      generatedAt: "2026-08-21T12:00:00.000Z",
      expiresAt: "2026-11-19T12:00:00.000Z",
      payload,
    });
  });

  it("marca canais indisponíveis, concorrentes e com falha sem confirmar o slot", async () => {
    delete process.env.WEB_PUSH_ENABLED;
    const unavailable = createHarness({
      user: { id: "user-1", name: "Sem Email", email: null, emailVerifiedAt: null, timezone: null },
      hasPushSubscription: false,
    });
    await unavailable.service.processDigestJob("user-1", "evening");
    assert.equal(unavailable.calls.filter((call) => call.method === "markDeliverySkipped").length, 2);

    process.env.WEB_PUSH_ENABLED = "true";
    const busy = createHarness({ processing: false });
    await assert.rejects(busy.service.processDigestJob("user-1", "morning"), /already processing/);
    assert.equal(busy.calls.some((call) => call.method === "markDigestSentForSlot"), false);

    const failed = createHarness({ emailError: new Error("mail unavailable") });
    await assert.rejects(failed.service.processDigestJob("user-1", "morning"), /mail unavailable/);
    assert.equal(failed.calls.some((call) => call.method === "markDeliveryFailed"), true);
    assert.equal(failed.calls.some((call) => call.method === "createPushOnlyOnce"), true);
  });

  it("retorna null quando o relatório não pertence ao usuário", async () => {
    const { service } = createHarness({ report: null });
    assert.equal(await service.getReportForUser("user-1", "missing"), null);
  });

  it("entrega relatório vespertino pelos dois canais", async () => {
    process.env.WEB_PUSH_ENABLED = "true";
    const { calls, service, getPersistedReport } = createHarness();

    await service.processDigestJob("user-1", "evening", "evening-run");

    assert.equal(getPersistedReport()!.slot, SalesDigestSlot.EVENING);
    assert.equal(calls.some((call) => call.method === "sendEmailStrict"), true);
    const push = calls.find((call) => call.method === "createPushOnlyOnce")!;
    assert.equal(push.args[1], "SALES_DIGEST_EVENING");
  });

  it("cobre agregações vazias e fallbacks de conta e pedido", async () => {
    const { service } = createHarness();
    const internal = service as any;

    assert.deepEqual(internal.aggregateSnapshotRows([]), {
      revenue: 0,
      orders: 0,
      units: 0,
      cancelled: 0,
      visits: 0,
      adSpend: 0,
      grossProfit: 0,
      contributionProfit: 0,
      contributionMargin: 0,
      avgTicket: 0,
    });
    const defensive = internal.aggregateSnapshotRows([
      { marketplaceAccountId: "account-1", revenue: 0, orders: 0 },
    ]);
    assert.equal(defensive.units, 0);
    assert.equal(defensive.cancelled, 0);
    assert.equal(defensive.visits, 0);
    assert.equal(defensive.adSpend, 0);
    assert.equal(defensive.grossProfit, 0);

    assert.equal(internal.orderGmv({ totalAmount: 10, orderItems: null }), 10);
    assert.equal(
      internal.orderGmv({
        totalAmount: 10,
        orderItems: [{}, { unitPrice: 5, quantity: 2 }],
      }),
      10,
    );

    assert.deepEqual(
      await internal.buildAccountBreakdown("user-1", "America/Sao_Paulo", "2026-08-21", []),
      [],
    );

    internal.marketplaceAccountRepository.findAllByUserId = async () => [];
    internal.snapshotRepository.getDashboardItemPerformanceForRanges = async () => ({
      current: { cmv: 0 },
      previous: { cmv: 0 },
    });
    internal.snapshotRepository.sumAdSpend = async () => 0;
    internal.orderCostsQuery.getDashboardCostsForRanges = async () => ({
      current: { fees: 0, shipping: 0, accountTax: 0 },
      previous: { fees: 0, shipping: 0, accountTax: 0 },
    });
    const accounts = await internal.buildAccountBreakdown(
      "user-1",
      "America/Sao_Paulo",
      "2026-08-21",
      [{ marketplaceAccountId: "abcdefghi", revenue: 0, orders: 0 }],
    );
    assert.equal(accounts[0].label, "Mercado Livre abcdef");
    assert.equal(accounts[0].marketplace, "MERCADO_LIVRE");
    assert.equal(accounts[0].agg.contributionMargin, 0);
  });

  it("não consulta pedidos quando o limite horário antecede o início do dia", async () => {
    const { calls, service } = createHarness();
    const buckets = await (service as any).computeHourBuckets(
      "user-1",
      "America/Sao_Paulo",
      "2026-08-21",
      new Date("2026-08-20T00:00:00.000Z"),
    );
    assert.equal(buckets.length, 24);
    assert.equal(
      calls.some((call) => call.method === "findConfirmedOrdersForMetrics"),
      false,
    );
  });
});

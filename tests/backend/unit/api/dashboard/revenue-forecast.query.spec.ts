import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RevenueForecastQuery } from "@orbmetrics/api/dashboard/queries/revenue-forecast.query";
import { DashboardController } from "@orbmetrics/api/dashboard/dashboard.controller";
import { DashboardService } from "@orbmetrics/api/dashboard/dashboard.service";
import { RevenueForecastFiltersDto } from "@orbmetrics/api/dashboard/dto/revenue-forecast-filters.dto";
import { validate } from "class-validator";
import { formatInTimeZone } from "date-fns-tz";

const now = new Date("2026-10-10T15:00:00.000Z");
const accounts = [
  { id: "ml-1", marketplace: "MERCADO_LIVRE", sellerName: "Loja ML", externalId: "1" },
  { id: "sh-1", marketplace: "SHOPEE", sellerName: "Loja Shopee", externalId: "2" },
];
const filters = {
  timezone: "America/Sao_Paulo",
};

function row(accountId: string, date: string, revenue: number) {
  return { marketplaceAccountId: accountId, date: new Date(`${date}T00:00:00.000Z`), revenue };
}

describe("RevenueForecastQuery", () => {
  it("projeta fechamento civil do mês com snapshots diários, dias sem venda e escopo autorizado", async () => {
    const calls: Array<{ userId: string; filters: Record<string, unknown> }> = [];
    const query = new RevenueForecastQuery({
      getDailyRevenue: async (userId: string, queryFilters: Record<string, unknown>) => {
        calls.push({ userId, filters: queryFilters });
        return [
          row("ml-1", "2026-10-01", 1000),
          row("ml-1", "2026-10-04", 700),
          row("sh-1", "2026-10-05", 1400),
          row("ml-1", "2026-10-10", 350),
        ];
      },
    } as never);

    const result = await query.execute("owner-1", filters, accounts, now);

    assert.equal(result.status, "ready");
    assert.equal(result.monthEnd, "2026-10-31");
    assert.equal(result.sampleDays, 7);
    assert.equal(result.remainingDays, 21);
    assert.equal(result.sampleFrom, "2026-10-03");
    assert.equal(result.sampleTo, "2026-10-09");
    assert.equal(result.sampleRevenue, 2100);
    assert.equal(result.realized, 3450);
    assert.equal(result.dailyAverage, 300);
    assert.equal(result.projectedTotal, 9750);
    assert.deepEqual(result.channels.map((channel) => channel.projectedTotal), [4150, 5600].sort((a, b) => b - a));
    assert.deepEqual(result.chart[0], { date: "2026-10-01", actual: 1000, projected: null });
    assert.deepEqual(result.chart[9], { date: "2026-10-10", actual: 3450, projected: 3450 });
    assert.deepEqual(result.chart[result.chart.length - 1], { date: "2026-10-31", actual: null, projected: 9750 });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].userId, "owner-1");
    assert.deepEqual(calls[0].filters.accountIds, ["ml-1", "sh-1"]);
    assert.equal((calls[0].filters.dateFrom as Date).toISOString(), "2026-10-01T00:00:00.000Z");
  });

  it("usa o dia local no limite de meia-noite e mantém um mês de um único dia restante", async () => {
    const query = new RevenueForecastQuery({ getDailyRevenue: async () => [row("ml-1", "2026-02-26", 100)] } as never);
    const result = await query.execute("owner-1", {
      timezone: "America/Sao_Paulo",
    }, accounts.slice(0, 1), new Date("2026-02-28T02:30:00.000Z"));
    assert.equal(result.asOfDate, "2026-02-27");
    assert.equal(result.monthEnd, "2026-02-28");
    assert.equal(result.remainingDays, 1);
    assert.equal(result.sampleTo, "2026-02-26");
    assert.equal(result.projectedTotal, 114.29);
  });

  it("não inventa ritmo quando não houve venda e evita leitura sem contas", async () => {
    let reads = 0;
    const query = new RevenueForecastQuery({ getDailyRevenue: async () => { reads++; return []; } } as never);
    const empty = await query.execute("owner-1", filters, accounts, now);
    assert.equal(empty.status, "no_sales");
    assert.equal(empty.projectedTotal, 0);
    assert.equal(reads, 1);
    const noAccounts = await query.execute("owner-1", filters, [], now);
    assert.equal(noAccounts.status, "no_accounts");
    assert.equal(reads, 1);
  });

  it("usa janela passada que cruza o mês sem somar setembro ao realizado de outubro", async () => {
    let requestedFrom: Date | null = null;
    const query = new RevenueForecastQuery({ getDailyRevenue: async (_userId: string, queryFilters: { dateFrom: Date }) => {
      requestedFrom = queryFilters.dateFrom;
      return [row("ml-1", "2026-09-29", 300), row("ml-1", "2026-10-01", 100)];
    } } as never);
    const result = await query.execute("owner-1", { timezone: "UTC" },
      [{ ...accounts[0], sellerName: null }], new Date("2026-10-02T12:00:00.000Z"));
    assert.equal(requestedFrom?.toISOString(), "2026-09-25T00:00:00.000Z");
    assert.equal(result.sampleDays, 7);
    assert.equal(result.sampleRevenue, 400);
    assert.equal(result.realized, 100);
    assert.equal(result.projectedTotal, 1757.14);
    assert.equal(result.channels[0].label, "Conta 1");
  });

  it("fixa a janela nos sete dias completos e usa os defaults de relógio e timezone", async () => {
    const query = new RevenueForecastQuery({ getDailyRevenue: async () => [] } as never);
    const fixed = await query.execute("owner-1", { timezone: "UTC" }, accounts, now);
    assert.equal(fixed.sampleFrom, "2026-10-03");
    assert.equal(fixed.sampleTo, "2026-10-09");
    assert.equal(fixed.sampleDays, 7);

    const todayLocal = formatInTimeZone(new Date(), "America/Sao_Paulo", "yyyy-MM-dd");
    const defaulted = await query.execute("owner-1", {}, accounts);
    assert.equal(defaulted.asOfDate, todayLocal);
  });

  it("mantém total, canais e último ponto do gráfico consistentes após arredondamento", async () => {
    const query = new RevenueForecastQuery({
      getDailyRevenue: async () => [
        row("ml-1", "2026-10-09", 0.01),
        row("sh-1", "2026-10-09", 0.01),
      ],
    } as never);
    const result = await query.execute("owner-1", { timezone: "UTC" }, accounts, now);
    assert.equal(result.projectedTotal, 0.08);
    assert.equal(result.projectedRemaining, 0.06);
    assert.equal(result.channels.reduce((sum, channel) => sum + channel.projectedTotal, 0), result.projectedTotal);
    assert.equal(result.chart[result.chart.length - 1].projected, result.projectedTotal);
  });

  it("no último dia não projeta vendas para dias inexistentes", async () => {
    const query = new RevenueForecastQuery({
      getDailyRevenue: async () => [row("ml-1", "2026-10-30", 700), row("ml-1", "2026-10-31", 100)],
    } as never);
    const result = await query.execute("owner-1", { timezone: "UTC" },
      accounts.slice(0, 1), new Date("2026-10-31T15:00:00.000Z"));
    assert.equal(result.remainingDays, 0);
    assert.equal(result.projectedRemaining, 0);
    assert.equal(result.projectedTotal, 800);
  });

  it("no último dia exibe o realizado mesmo sem vendas nos sete dias anteriores", async () => {
    const query = new RevenueForecastQuery({
      getDailyRevenue: async () => [row("ml-1", "2026-10-01", 100)],
    } as never);
    const result = await query.execute("owner-1", { timezone: "UTC" },
      accounts.slice(0, 1), new Date("2026-10-31T15:00:00.000Z"));
    assert.equal(result.status, "ready");
    assert.equal(result.sampleRevenue, 0);
    assert.equal(result.projectedTotal, 100);
    assert.equal(result.projectedRemaining, 0);
  });

  it("gera todos os day keys do mês mesmo quando o host atravessa horário de verão", async () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const query = new RevenueForecastQuery({ getDailyRevenue: async () => [row("ml-1", "2026-03-07", 100)] } as never);
      const result = await query.execute("owner-1", { timezone: "UTC" },
        accounts.slice(0, 1), new Date("2026-03-08T15:00:00.000Z"));
      assert.equal(result.chart.length, 31);
      assert.equal(new Set(result.chart.map((point) => point.date)).size, 31);
      assert.equal(result.chart[7].date, "2026-03-08");
      assert.equal(result.chart[8].date, "2026-03-09");
      assert.equal(result.chart[30].date, "2026-03-31");
    } finally {
      if (previousTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimezone;
    }
  });
});

describe("DashboardController revenue forecast", () => {
  it("bloqueia membro com faturamento oculto antes de consultar o service", async () => {
    let called = false;
    const controller = new DashboardController({ getRevenueForecast: async () => { called = true; } } as never);
    await assert.rejects(
      controller.revenueForecast({ user: { id: "member", ownerId: "owner", isMember: true,
        permissions: { "dashboard.overview": { access: "read", hiddenMetrics: ["revenue"] } } } }, {}),
      (error: { status?: number }) => error.status === 403,
    );
    assert.equal(called, false);
  });

  it("encaminha identidade do owner, timezone e filtros autorizados", async () => {
    let input: { userId: string; filters: Record<string, unknown> } | null = null;
    const controller = new DashboardController({
      getRevenueForecast: async (userId: string, queryFilters: Record<string, unknown>) => {
        input = { userId, filters: queryFilters };
        return { status: "ready" };
      },
    } as never);
    const result = await controller.revenueForecast({ user: {
      id: "member", ownerId: "owner", timezone: "Europe/Lisbon", isMember: true,
      permissions: { "dashboard.overview": { access: "read" } },
    } }, { marketplaceAccountId: "ml-1" });
    assert.deepEqual(result, { status: "ready" });
    assert.deepEqual(input, { userId: "owner", filters: {
      marketplaceAccountId: "ml-1", timezone: "Europe/Lisbon",
    } });
  });
});

describe("DashboardService revenue forecast", () => {
  it("resolve escopo do owner antes de consultar o Query Object", async () => {
    let queryInput: Record<string, unknown> | null = null;
    const service = new DashboardService(
      undefined as never, undefined as never, undefined as never, undefined as never,
      undefined as never, undefined as never, undefined as never, undefined as never,
      undefined as never,
      { execute: async (userId: string, queryFilters: Record<string, unknown>, queryAccounts: unknown[]) => {
        queryInput = { userId, filters: queryFilters, accounts: queryAccounts };
        return { status: "ready" };
      } } as never,
      undefined as never,
      { resolveWithAccounts: async () => ({ accountIds: ["ml-1"], accounts: accounts.slice(0, 1) }) } as never,
    );
    const result = await service.getRevenueForecast("owner-1", {
      marketplaceAccountId: "ml-1",
    });
    assert.deepEqual(result, { status: "ready" });
    assert.deepEqual(queryInput, { userId: "owner-1", filters: {
      marketplaceAccountId: "ml-1", accountIds: ["ml-1"],
    }, accounts: accounts.slice(0, 1) });
  });
});

describe("RevenueForecastFiltersDto", () => {
  it("aceita os filtros de escopo e rejeita período e marketplace desconhecido", async () => {
    const valid = Object.assign(new RevenueForecastFiltersDto(), {
      companyId: "company-1", marketplaceAccountId: "account-1", marketplace: "SHOPEE",
    });
    assert.deepEqual(await validate(valid), []);
    Object.assign(valid, { period: "7d" });
    valid.marketplace = "UNKNOWN" as never;
    assert.equal((await validate(valid, { whitelist: true, forbidNonWhitelisted: true })).length, 2);
  });
});

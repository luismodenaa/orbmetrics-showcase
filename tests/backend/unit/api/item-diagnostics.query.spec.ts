import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ItemDiagnosticsQuery } from "@orbmetrics/api/items/queries/item-diagnostics.query";
import { classifyItemDiagnostic } from "@orbmetrics/api/items/queries/item-diagnostics.helpers";
import { ItemDiagnosticFilter } from "@orbmetrics/api/items/dto/filter-item-diagnostics.dto";
import { FilterItemDiagnosticsDto } from "@orbmetrics/api/items/dto/filter-item-diagnostics.dto";
import { ItemsController } from "@orbmetrics/api/items/items.controller";
import { plainToInstance } from "class-transformer";
import { validateSync } from "class-validator";
import type { ItemDiagnosticMetric } from "@orbmetrics/core/snapshots/interfaces/i-snapshot.repository";

const metric: ItemDiagnosticMetric = {
  marketplaceAccountId: "account-1", externalId: "MLB-1", visits: 200, soldQty: 3,
  ordersCount: 2, measuredDays: 7, ordersMeasuredDays: 7, measuredAt: new Date("2026-10-11T12:00:00Z"),
};
const collectionStarts = [{ marketplaceAccountId: "account-1", coverageStartDate: new Date("2026-10-01T00:00:00.000Z") }];

describe("item diagnostics", () => {
  it("converte paginação da query HTTP e aplica seus limites", () => {
    const valid = plainToInstance(FilterItemDiagnosticsDto, { page: "2", limit: "50" });
    assert.equal(valid.page, 2);
    assert.equal(valid.limit, 50);
    assert.deepEqual(validateSync(valid), []);
    const invalid = plainToInstance(FilterItemDiagnosticsDto, { page: "0", limit: "51" });
    assert.equal(validateSync(invalid).length, 2);
    assert.equal(validateSync(plainToInstance(FilterItemDiagnosticsDto, { search: "a".repeat(201) })).length, 1);
    assert.deepEqual(validateSync(plainToInstance(FilterItemDiagnosticsDto, { search: "Café", diagnostic: "with_sales" })), []);
  });

  it("usa o owner e timezone da sessão no endpoint", async () => {
    const calls: unknown[][] = [];
    const controller = new ItemsController({} as never, {} as never, {
      execute: async (...args: unknown[]) => { calls.push(args); return {}; },
    } as never);
    await controller.diagnostics({ user: { ownerId: "owner-1", id: "member-1", timezone: "UTC" } }, { period: "7d" });
    await controller.diagnostics({ user: { id: "user-2" } }, { period: "7d" });
    assert.deepEqual(calls, [
      ["owner-1", { period: "7d" }, "UTC"],
      ["user-2", { period: "7d" }, "America/Sao_Paulo"],
    ]);
  });
  it("distingue pedidos e unidades por visita e exige cobertura completa", () => {
    const complete = classifyItemDiagnostic({ availableQty: 8 }, metric, 7);
    assert.equal(complete.kind, "no_issue");
    assert.equal(complete.ordersPerVisitPercent, 1);
    assert.equal(complete.unitsPerVisitPercent, 1.5);
    const missingOrders = classifyItemDiagnostic({ availableQty: 8 }, { ...metric, ordersMeasuredDays: 6 }, 7);
    assert.equal(missingOrders.kind, "insufficient_data");
    assert.equal(missingOrders.visits, null);
    assert.equal(missingOrders.measuredVisits, 200);
    assert.equal(missingOrders.ordersPerVisitPercent, null);
    const missingVisits = classifyItemDiagnostic({ availableQty: 8 }, { ...metric, measuredDays: 6 }, 7);
    assert.equal(missingVisits.kind, "insufficient_data");
    assert.equal(missingVisits.measuredVisits, 200);
    assert.equal(classifyItemDiagnostic({ availableQty: 8 }, undefined, 7).measuredVisits, null);
  });

  it("prioriza falta de estoque e só classifica conversão baixa com visitas e pedidos", () => {
    assert.equal(classifyItemDiagnostic({ availableQty: 0 }, metric, 7).kind, "out_of_stock");
    assert.equal(classifyItemDiagnostic({ availableQty: 2 }, { ...metric, visits: 300, ordersCount: 1 }, 7).kind, "low_conversion");
    assert.equal(classifyItemDiagnostic({ availableQty: 2 }, { ...metric, visits: 300, ordersCount: 0, soldQty: 0 }, 7).kind, "visits_without_sales");
    assert.equal(classifyItemDiagnostic({ availableQty: 2 }, { ...metric, visits: 0, ordersCount: 0, soldQty: 0 }, 7).kind, "zero_visits_zero_sales");
    assert.equal(classifyItemDiagnostic({ availableQty: 2 }, { ...metric, visits: 0, ordersCount: 1, soldQty: 1 }, 7).kind, "insufficient_data");
    assert.equal(classifyItemDiagnostic({ availableQty: 2 }, { ...metric, visits: 10, ordersCount: 0, soldQty: 1 }, 7).kind, "insufficient_data");
    const inconsistent = classifyItemDiagnostic({ availableQty: 2 }, { ...metric, soldQty: 0 }, 7);
    assert.equal(inconsistent.kind, "insufficient_data");
    assert.equal(inconsistent.ordersPerVisitPercent, null);
    assert.equal(inconsistent.unitsPerVisitPercent, null);
    assert.equal(classifyItemDiagnostic({ availableQty: 2 }, { ...metric, visits: 10, ordersCount: null }, 7).ordersPerVisitPercent, null);
    assert.equal(classifyItemDiagnostic({ availableQty: 2 }, undefined, 7).kind, "insufficient_data");
  });

  it("resolve escopo Mercado Livre, filtra antes de paginar e deixa benchmark indisponível", async () => {
    let requestedAccounts: string[] = [];
    const query = new ItemDiagnosticsQuery(
      { getItemDiagnosticMetrics: async (_userId: string, ranges: Array<{ marketplaceAccountId: string }>) => { requestedAccounts = ranges.map((range) => range.marketplaceAccountId); return [metric]; } } as never,
      { findItemVisitCollectionStarts: async () => collectionStarts, findActiveDiagnosticCatalog: async () => [
        { marketplaceAccountId: "account-1", externalId: "MLB-1", title: "Produto 1", availableQty: 8 },
        { marketplaceAccountId: "account-1", externalId: "MLB-2", title: "Produto 2", availableQty: 8 },
      ] } as never,
      { resolve: async () => ["account-1"] } as never,
    );
    const result = await query.execute("user-1", { dateFrom: "2026-10-01", dateTo: "2026-10-07", diagnostic: ItemDiagnosticFilter.ALL }, "UTC");
    assert.deepEqual(requestedAccounts, ["account-1"]);
    assert.equal(result.total, 2);
    assert.equal(result.counts.insufficient_data, 1);
    assert.equal(result.benchmarkRequired, true);
    const clamped = await query.execute("user-1", { dateFrom: "2026-10-01", dateTo: "2026-10-07", page: 99 }, "UTC");
    assert.equal(clamped.page, 1);
    assert.equal(clamped.items.length, 2);
    const unavailable = await query.execute("user-1", { dateFrom: "2026-10-01", dateTo: "2026-10-07", diagnostic: ItemDiagnosticFilter.LOW_TRAFFIC_HIGH_CONVERSION }, "UTC");
    assert.equal(unavailable.total, 0);
  });

  it("rejeita data inválida ou futura sem consultar repositórios", async () => {
    const query = new ItemDiagnosticsQuery({} as never, {} as never, {} as never);
    await assert.rejects(query.execute("user-1", { dateFrom: "2026-01-01" }, "UTC"), { name: "BadRequestException" });
    await assert.rejects(query.execute("user-1", { dateTo: "2026-01-01" }, "UTC"), { name: "BadRequestException" });
    await assert.rejects(query.execute("user-1", { dateFrom: "2026-02-30", dateTo: "2026-03-01" }, "UTC"), { name: "BadRequestException", message: "Data do período inválida" });
    await assert.rejects(query.execute("user-1", { dateFrom: "2999-01-01", dateTo: "2999-01-02" }, "UTC"), { name: "BadRequestException" });
    await assert.rejects(query.execute("user-1", { dateFrom: "2025-01-01", dateTo: "2026-01-01" }, "UTC"), { name: "BadRequestException" });
  });

  it("ordena diagnósticos completos primeiro e prioriza cobertura e vendas entre os parciais", async () => {
    const query = new ItemDiagnosticsQuery(
      { getItemDiagnosticMetrics: async () => [
        { ...metric, externalId: "B", visits: 100, measuredAt: null },
        { ...metric, externalId: "A", visits: 100, measuredAt: new Date("2026-10-11T13:00:00Z") },
        { ...metric, externalId: "C", visits: 50, measuredAt: new Date("2026-10-11T12:00:00Z") },
        { ...metric, externalId: "E", measuredDays: 3 },
        { ...metric, externalId: "F", measuredDays: 3, soldQty: 5 },
        { ...metric, externalId: "G", measuredDays: 3, soldQty: 5 },
      ] } as never,
      { findItemVisitCollectionStarts: async () => collectionStarts, findActiveDiagnosticCatalog: async () => [
        { marketplaceAccountId: "account-1", externalId: "D", title: "Sem dados", availableQty: 1 },
        { marketplaceAccountId: "account-1", externalId: "B", title: "Beta", availableQty: 1 },
        { marketplaceAccountId: "account-1", externalId: "C", title: "Charlie", availableQty: 1 },
        { marketplaceAccountId: "account-1", externalId: "A", title: "Alpha", availableQty: 1 },
        { marketplaceAccountId: "account-1", externalId: "E", title: "Parcial E", availableQty: 1 },
        { marketplaceAccountId: "account-1", externalId: "F", title: "Parcial F", availableQty: 1 },
        { marketplaceAccountId: "account-1", externalId: "G", title: "Parcial G", availableQty: 1 },
      ] } as never,
      { resolve: async () => ["account-1"] } as never,
    );
    const result = await query.execute("user-1", { dateFrom: "2026-10-01", dateTo: "2026-10-07", limit: 2, page: 2 }, "UTC");
    assert.deepEqual(result.items.map((item) => item.externalId), ["C", "F"]);
    const all = await query.execute("user-1", { dateFrom: "2026-10-01", dateTo: "2026-10-07" }, "UTC");
    assert.deepEqual(all.items.map((item) => item.externalId), ["A", "B", "C", "F", "G", "E", "D"]);
    assert.equal(result.measuredAt, "2026-10-11T13:00:00.000Z");
    const empty = new ItemDiagnosticsQuery(
      { getItemDiagnosticMetrics: async () => [] } as never,
      { findItemVisitCollectionStarts: async () => [], findActiveDiagnosticCatalog: async () => [] } as never,
      { resolve: async () => [] } as never,
    );
    assert.equal((await empty.execute("user-1", { period: "7d" }, "UTC")).measuredAt, null);
  });

  it("usa somente dias consolidados e não consulta visitas para hoje", async () => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const consolidatedThrough = new Date(new Date(`${todayKey}T00:00:00.000Z`).getTime() - 3 * 86_400_000).toISOString().slice(0, 10);
    const queriedEnds: string[] = [];
    const query = new ItemDiagnosticsQuery(
      { getItemDiagnosticMetrics: async (_userId: string, _ranges: unknown[], to: Date) => { queriedEnds.push(to.toISOString().slice(0, 10)); return []; } } as never,
      { findItemVisitCollectionStarts: async () => collectionStarts, findActiveDiagnosticCatalog: async () => [{ marketplaceAccountId: "account-1", externalId: "MLB-1", title: "Produto", availableQty: 1 }] } as never,
      { resolve: async () => ["account-1"] } as never,
    );
    const rolling = await query.execute("user-1", { period: "7d" }, "UTC");
    assert.equal(rolling.analysisDateTo, consolidatedThrough);
    assert.equal(rolling.consolidatedThrough, consolidatedThrough);
    assert.equal(rolling.dateTo, consolidatedThrough);
    assert.equal(Date.parse(rolling.dateTo) - Date.parse(rolling.dateFrom), 6 * 86_400_000);
    assert.deepEqual(queriedEnds, [consolidatedThrough]);
    const today = await query.execute("user-1", { dateFrom: todayKey, dateTo: todayKey }, "UTC");
    assert.equal(today.analysisDateTo, null);
    assert.equal(today.items[0]?.kind, "insufficient_data");
    assert.equal(today.items[0]?.coverageDays, 0);
    assert.equal(queriedEnds.length, 1);
  });

  it("combina busca por título, vendas observadas e paginação sem exigir taxa de conversão", async () => {
    const titles = ["Suporte", "Luminária de mesa", "Luminária de parede", "Luminária portátil"];
    const query = new ItemDiagnosticsQuery(
      { getItemDiagnosticMetrics: async () => [
        { ...metric, externalId: "a", visits: 900 },
        { ...metric, externalId: "b", visits: 400 },
        { ...metric, externalId: "c", visits: 42, measuredDays: 1 },
      ] } as never,
      { findItemVisitCollectionStarts: async () => collectionStarts, findActiveDiagnosticCatalog: async () =>
        titles.map((title, index) => ({
          marketplaceAccountId: "account-1", externalId: "abcd"[index], title, availableQty: 1,
        })),
      } as never,
      { resolve: async () => ["account-1"] } as never,
    );
    const range = { dateFrom: "2026-10-01", dateTo: "2026-10-07" };
    const result = await query.execute("user-1", {
      ...range, search: "  LUMINARIA  ", diagnostic: ItemDiagnosticFilter.WITH_SALES, page: 2, limit: 1,
    }, "UTC");
    assert.equal(result.total, 2);
    assert.equal(result.withSalesCount, 2);
    assert.equal(result.counts.insufficient_data, 2);
    assert.equal(result.items[0].externalId, "c");
    assert.equal(result.items[0].ordersPerVisitPercent, null);
    const partial = await query.execute("user-1", {
      ...range, search: "luminaria", diagnostic: ItemDiagnosticFilter.INSUFFICIENT_DATA,
    }, "UTC");
    assert.deepEqual(partial.items.map((item) => item.externalId), ["c", "d"]);
    assert.equal((await query.execute("user-1", { ...range, search: "inexistente" }, "UTC")).total, 0);
  });

  it("calcula a referência antes da busca e diferencia amostra disponível de oportunidade", async () => {
    const peers = Array.from({ length: 20 }, (_, index) => ({
      ...metric, externalId: `peer-${index}`, visits: 100 + index,
      ordersCount: index < 11 ? 2 : 0, soldQty: index < 11 ? 2 : 0,
    }));
    const listings = [
      ...peers,
      { ...metric, externalId: "winner", visits: 40, ordersCount: 4, soldQty: 4 },
      { ...metric, externalId: "winner-2", visits: 30, ordersCount: 3, soldQty: 3 },
    ];
    const query = new ItemDiagnosticsQuery(
      { getItemDiagnosticMetrics: async () => listings } as never,
      { findItemVisitCollectionStarts: async () => collectionStarts, findActiveDiagnosticCatalog: async () =>
        listings.map(({ marketplaceAccountId, externalId }) => ({
          marketplaceAccountId, externalId, categoryId: "MLB123",
          title: externalId.startsWith("winner") ? `Oportunidade ${externalId}` : externalId,
          availableQty: 1,
        })),
      } as never,
      { resolve: async () => ["account-1"] } as never,
    );
    const options = {
      dateFrom: "2026-10-01", dateTo: "2026-10-07",
      diagnostic: ItemDiagnosticFilter.LOW_TRAFFIC_HIGH_CONVERSION,
    };
    const result = await query.execute("user-1", { ...options, search: "oportunidade", limit: 1 }, "UTC");
    assert.equal(result.benchmarkRequired, false);
    assert.equal(result.counts.low_traffic_high_conversion, 2);
    assert.equal(result.totalPages, 2);
    assert.equal(result.items[0].externalId, "winner");
    assert.equal(result.items[0].benchmark?.maximumVisits, 104);
    const noMatch = await query.execute("user-1", { ...options, search: "peer-0" }, "UTC");
    assert.equal(noMatch.benchmarkRequired, false);
    assert.equal(noMatch.total, 0);
  });

  it("analisa cada conta somente desde a sua ativação e ignora vendas anteriores", async () => {
    let ranges: Array<{ marketplaceAccountId: string; dateFrom: Date }> = [];
    const query = new ItemDiagnosticsQuery(
      { getItemDiagnosticMetrics: async (_userId: string, requested: typeof ranges) => {
        ranges = requested;
        return [
          { ...metric, marketplaceAccountId: "account-1", measuredDays: 3, ordersMeasuredDays: 3, visits: 300, ordersCount: 0, soldQty: 0 },
          { ...metric, marketplaceAccountId: "account-2", externalId: "MLB-2", measuredDays: 1, ordersMeasuredDays: 1, visits: 0, ordersCount: 0, soldQty: 0 },
        ];
      } } as never,
      { findActiveDiagnosticCatalog: async () => [
        { marketplaceAccountId: "account-1", externalId: "MLB-1", title: "Produto 1", availableQty: 1 },
        { marketplaceAccountId: "account-2", externalId: "MLB-2", title: "Produto 2", availableQty: 1 },
        { marketplaceAccountId: "account-3", externalId: "MLB-3", title: "Produto 3", availableQty: 1 },
        { marketplaceAccountId: "account-4", externalId: "MLB-4", title: "Produto 4", availableQty: 1 },
      ], findItemVisitCollectionStarts: async () => [
        { marketplaceAccountId: "account-1", coverageStartDate: new Date("2026-10-05T00:00:00.000Z") },
        { marketplaceAccountId: "account-2", coverageStartDate: new Date("2026-10-07T00:00:00.000Z") },
        { marketplaceAccountId: "account-4", coverageStartDate: new Date("2026-10-08T00:00:00.000Z") },
      ] } as never,
      { resolve: async () => ["account-1", "account-2", "account-3", "account-4"] } as never,
    );
    const result = await query.execute("user-1", { dateFrom: "2026-10-01", dateTo: "2026-10-07" }, "UTC");
    assert.deepEqual(ranges, [
      { marketplaceAccountId: "account-1", dateFrom: new Date("2026-10-05T00:00:00.000Z") },
      { marketplaceAccountId: "account-2", dateFrom: new Date("2026-10-07T00:00:00.000Z") },
    ]);
    assert.equal(result.counts.visits_without_sales, 1);
    assert.equal(result.counts.zero_visits_zero_sales, 1);
    assert.equal(result.counts.insufficient_data, 2);
    assert.deepEqual(result.items.map(({ marketplaceAccountId, coverageDays, analysisDateFrom }) => ({ marketplaceAccountId, coverageDays, analysisDateFrom })), [
      { marketplaceAccountId: "account-1", coverageDays: 3, analysisDateFrom: "2026-10-05" },
      { marketplaceAccountId: "account-2", coverageDays: 1, analysisDateFrom: "2026-10-07" },
      { marketplaceAccountId: "account-3", coverageDays: 0, analysisDateFrom: null },
      { marketplaceAccountId: "account-4", coverageDays: 0, analysisDateFrom: "2026-10-08" },
    ]);
  });
});

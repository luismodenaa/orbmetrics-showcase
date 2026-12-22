import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PromotionMutationQueryService } from "@orbmetrics/core/promotions/promotion-mutation-query.service";

const now = new Date("2026-08-21T12:00:00.000Z");
function record(overrides: Record<string, unknown> = {}) {
  return {
    id: "request", ownerId: "owner", requestedByUserId: "user", marketplaceAccountId: "account",
    marketplace: "MERCADO_LIVRE", operation: "CREATE", status: "QUEUED", campaignName: "Campanha",
    sourcePromotionId: null, campaignMlId: null, campaignType: null, composerConfig: null,
    totalItems: 10, processedItems: 2, successItems: 2, failedItems: 0, error: null,
    startedAt: null, finishedAt: null, createdAt: now, updatedAt: now, jobId: "job",
    marketplaceAccount: { id: "account", marketplace: "MERCADO_LIVRE", externalId: "seller", sellerName: " Loja " },
    ...overrides,
  } as any;
}

describe("PromotionMutationQueryService", () => {
  it("mapeia progresso e todos os estágios de falha", async () => {
    const rows = [
      record(),
      record({ id: "account", status: "FAILED", error: "Conta desconectada" }),
      record({ id: "partial-items", status: "PARTIAL", failedItems: 1 }),
      record({ id: "partial-sync", status: "PARTIAL", failedItems: 0 }),
      record({ id: "queue", status: "FAILED", startedAt: null }),
      record({ id: "campaign", status: "FAILED", startedAt: now, campaignMlId: null }),
      record({ id: "items", status: "FAILED", startedAt: now, campaignMlId: "c", processedItems: 2 }),
      record({ id: "sync", status: "FAILED", startedAt: now, campaignMlId: "c", processedItems: 99, totalItems: 10, sellerName: null, marketplaceAccount: { id: "account", marketplace: "MERCADO_LIVRE", externalId: "seller", sellerName: " " } }),
      record({ id: "complete", status: "COMPLETED", processedItems: -1, successItems: -1, failedItems: -1, startedAt: now, finishedAt: now }),
    ];
    const repository = { findActiveForScope: async () => rows.slice(0, 1), findRecentForScope: async () => rows.slice(1) };
    const service = new PromotionMutationQueryService(repository as never, {} as never);
    const result = await service.listForScope({ ownerId: "owner", currentUserId: "user", marketplaceAccountIds: ["account"] });
    const byId = new Map([...result.active, ...result.recent].map((view) => [view.requestId, view]));
    assert.equal(byId.get("partial-items")?.failureStage, "item_application");
    assert.equal(byId.get("partial-sync")?.failureStage, "final_sync");
    assert.equal(byId.get("queue")?.failureStage, "queue");
    assert.equal(byId.get("campaign")?.failureStage, "campaign_creation");
    assert.equal(byId.get("items")?.failureStage, "item_application");
    assert.equal(byId.get("sync")?.failureStage, "final_sync");
    assert.equal(byId.get("sync")?.account.label, "seller");
    assert.deepEqual(byId.get("complete")?.progress, { total: 10, processed: 0, succeeded: 0, failed: 0, pending: 0, notProcessed: 10 });
    assert.equal(byId.get("complete")?.finishedAt, now.toISOString());
    assert.equal(typeof result.serverTime, "string");
  });

  it("recusa detalhe fora do escopo", async () => {
    const service = new PromotionMutationQueryService({ findOwnedDetail: async () => null } as never, {} as never);
    await assert.rejects(service.getDetail({ requestId: "r", ownerId: "o", currentUserId: "u", marketplaceAccountIds: [], query: { page: 1, pageSize: 20 } }), (error: any) => error.getStatus?.() === 404);
  });

  it("busca catálogo, enriquece itens e distingue não processado/falha", async () => {
    const request = record({ status: "FAILED", startedAt: now, campaignMlId: "c", processedItems: 1, totalItems: 3 });
    const calls: any[] = [];
    const repository = {
      findOwnedDetail: async () => request,
      findItemIds: async () => ["MLB1", "MLB2", "MLB3"],
      findItemsPage: async (input: any) => { calls.push(input); return { page: 1, total: 3, totalPages: 1, items: [
        { mlItemId: "MLB1", status: "PENDING", attempts: 0, dealPrice: null, topDealPrice: null, stock: null, error: null },
        { mlItemId: "MLB2", status: "FAILED", attempts: 2, dealPrice: 10, topDealPrice: 20, stock: 1, error: "provider error" },
        { mlItemId: "MLB3", status: "SUCCESS", attempts: 1, dealPrice: 10, topDealPrice: null, stock: null, error: null },
      ] }; },
    };
    const items = {
      findExternalIdsByCatalogSearch: async (...args: any[]) => { calls.push(args); return ["MLB2"]; },
      findByExternalIdsForAccount: async () => [
        { externalId: "MLB1", title: " Produto ", thumbnail: "img", sku: "sku" },
        { externalId: "MLB2", title: " ", thumbnail: null, sku: null },
      ],
    };
    const service = new PromotionMutationQueryService(repository as never, items as never);
    const detail = await service.getDetail({ requestId: "r", ownerId: "o", currentUserId: "other", marketplaceAccountIds: ["account"], query: { search: " Produto ", itemStatus: "FAILED", page: 1, pageSize: 20 } as never });
    assert.deepEqual(detail.items.map((item) => item.outcome), ["NOT_PROCESSED", "FAILED", "SUCCESS"]);
    assert.deepEqual(detail.items.map((item) => item.title), ["Produto", "MLB2", "MLB3"]);
    assert.equal(detail.items[1]?.failure?.message.length! > 0, true);
    assert.equal(detail.request.requestedByCurrentUser, false);
    assert.equal(calls[1].catalogExternalIds[0], "MLB2");
  });

  it("omite busca de catálogo quando search está vazio", async () => {
    let searched = false;
    const request = record({ status: "QUEUED" });
    const repository = { findOwnedDetail: async () => request, findItemsPage: async () => ({ page: 1, total: 0, totalPages: 1, items: [] }) };
    const items = { findExternalIdsByCatalogSearch: async () => { searched = true; return []; }, findByExternalIdsForAccount: async () => [] };
    const service = new PromotionMutationQueryService(repository as never, items as never);
    const detail = await service.getDetail({ requestId: "r", ownerId: "o", currentUserId: "u", marketplaceAccountIds: ["a"], query: { search: " ", page: 1, pageSize: 10 } });
    assert.equal(searched, false);
    assert.equal(detail.items.length, 0);
  });
});

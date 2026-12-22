import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PositioningAnalysisStateService } from "@orbmetrics/core/positioning/positioning-analysis-state.service";

function state(overrides: Record<string, unknown> = {}) {
  return {
    requestId: "request-1",
    userId: "user-1",
    marketplaceAccountId: "account-1",
    sellerName: "Minha loja",
    query: "Produto Premium",
    status: "completed",
    progress: 100,
    message: "Concluído",
    createdAt: "2026-08-21T10:00:00.000Z",
    updatedAt: "2026-08-21T10:01:00.000Z",
    response: {
      summary: { bestPosition: 2, ownFoundCount: 1 },
      searchedResults: 40,
      maxResultsScanned: 100,
    },
    error: null,
    ...overrides,
  } as any;
}

function createHarness() {
  const values = new Map<string, unknown>();
  const published: Array<{ channel: string; payload: any }> = [];
  const deleted: string[] = [];
  const cache = {
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: unknown) => values.set(key, value),
    del: async (key: string) => {
      deleted.push(key);
      values.delete(key);
    },
    publish: async (channel: string, payload: any) => published.push({ channel, payload }),
  };
  return {
    service: new PositioningAnalysisStateService(cache as never),
    values,
    published,
    deleted,
  };
}

describe("PositioningAnalysisStateService", () => {
  it("gera chaves estáveis e hash normalizado da consulta", () => {
    const { service } = createHarness();
    assert.equal(service.buildRequestKey("u", "r"), "positioning:u:request:r");
    assert.equal(service.buildHistoryKey("u"), "positioning:u:recent");
    assert.equal(service.buildRecentDismissedKey("u", "r"), "positioning:u:recent-dismissed:r");
    assert.equal(
      service.buildCacheKey({ userId: "u", marketplaceAccountId: "a", query: " Produto " }),
      service.buildCacheKey({ userId: "u", marketplaceAccountId: "a", query: "produto" }),
    );
    assert.match(service.buildCacheKey({ userId: "u", marketplaceAccountId: "a", query: "x" }), /^positioning:u:cache:a:[a-f0-9]{24}$/);
  });

  it("persiste estado, histórico e publica a atualização", async () => {
    const { service, values, published } = createHarness();
    await service.setState(state());
    assert.deepEqual(await service.getState("user-1", "request-1"), state());
    assert.equal((await service.getStateOrThrow("user-1", "request-1")).status, "completed");
    const history = await service.getHistory("user-1");
    assert.equal(history.ttlSeconds, 86400);
    assert.deepEqual(history.items[0], {
      requestId: "request-1",
      marketplaceAccountId: "account-1",
      sellerName: "Minha loja",
      query: "Produto Premium",
      status: "completed",
      progress: 100,
      message: "Concluído",
      createdAt: "2026-08-21T10:00:00.000Z",
      updatedAt: "2026-08-21T10:01:00.000Z",
      completedAt: "2026-08-21T10:01:00.000Z",
      bestPosition: 2,
      ownFoundCount: 1,
      searchedResults: 40,
      maxResultsScanned: 100,
      response: state().response,
      error: null,
    });
    assert.equal(published[0]?.channel, "orbmetrics:positioning:request-1");
    assert.equal(values.has("positioning:user-1:request:request-1"), true);
  });

  it("ordena, substitui e limita o histórico recente", async () => {
    const { service, values } = createHarness();
    values.set(
      "positioning:user-1:recent",
      Array.from({ length: 10 }, (_, index) => ({
        ...state({ requestId: `old-${index}`, updatedAt: `2026-08-${String(index + 1).padStart(2, "0")}T00:00:00.000Z` }),
        completedAt: null,
      })),
    );
    await service.setState(state({ requestId: "new", status: "processing", updatedAt: "2026-08-21T12:00:00.000Z", response: null, error: "pending" }));
    const history = await service.getHistory("user-1");
    assert.equal(history.items.length, 10);
    assert.equal(history.items[0]?.requestId, "new");
    assert.equal(history.items[0]?.completedAt, null);
    assert.equal(history.items[0]?.bestPosition, null);
  });

  it("respeita descarte recente e remove lista vazia", async () => {
    const { service, values, deleted } = createHarness();
    values.set("positioning:user-1:recent-dismissed:request-1", true);
    await service.setState(state());
    assert.deepEqual((await service.getHistory("user-1")).items, []);

    values.set("positioning:user-1:recent", [
      { requestId: "request-1" },
    ]);
    await service.removeHistoryEntry("user-1", "request-1");
    assert.equal(deleted.includes("positioning:user-1:recent"), true);

    values.set("positioning:user-1:recent", [
      { requestId: "request-1" },
      { requestId: "request-2" },
    ]);
    await service.removeHistoryEntry("user-1", "request-1");
    assert.deepEqual(values.get("positioning:user-1:recent"), [{ requestId: "request-2" }]);
  });

  it("protege estado ausente e cacheia resposta concluída", async () => {
    const { service } = createHarness();
    await assert.rejects(service.getStateOrThrow("user-1", "missing"), (error: unknown) => (error as any).getStatus?.() === 404);
    const response = state().response;
    await service.setCompletedCache("cache-key", response);
    assert.equal(await service.getCompletedCache("cache-key"), response);
  });

  it("emite estado inicial e eventos locais somente para o proprietário", async () => {
    const { service, values } = createHarness();
    values.set("positioning:user-1:request:request-1", state());
    const received: unknown[] = [];
    const subscription = service.createStream("user-1", "request-1").subscribe((event) => received.push(event.data));
    await new Promise((resolve) => setImmediate(resolve));
    (service as any).emitLocal({ requestId: "request-1", state: state({ message: "Atualizado" }) });
    (service as any).emitLocal({ requestId: "request-1", state: state({ userId: "other" }) });
    subscription.unsubscribe();
    assert.equal((received[0] as any).message, "Concluído");
    assert.equal((received[1] as any).message, "Atualizado");
    assert.equal(received.length, 2);
  });

  it("recebe pub/sub externo e ignora origem própria ou payload inválido", async () => {
    const { service } = createHarness();
    const received: unknown[] = [];
    const subscription = service.createStream("user-1", "request-1").subscribe((event) => {
      if (event.data) received.push(event.data);
    });
    const instanceId = (service as any).instanceId;
    (service as any).handlePubSubMessage(JSON.stringify({ originInstanceId: "other", event: { requestId: "request-1", state: state() } }));
    (service as any).handlePubSubMessage(JSON.stringify({ originInstanceId: instanceId, event: { requestId: "request-1", state: state({ message: "own" }) } }));
    (service as any).handlePubSubMessage(JSON.stringify({ originInstanceId: "other", event: {} }));
    (service as any).handlePubSubMessage("not-json");
    subscription.unsubscribe();
    assert.equal(received.length, 1);
  });

  it("preserva fluxo quando publicação falha e destrói subscriber configurado", async () => {
    const service = new PositioningAnalysisStateService({
      get: async () => false,
      set: async () => undefined,
      publish: async () => { throw new Error("redis down"); },
    } as never);
    await service.setState(state());
    let quit = 0;
    (service as any).subscriber = { quit: async () => { quit += 1; } };
    await service.onModuleDestroy();
    assert.equal(quit, 1);
  });
});

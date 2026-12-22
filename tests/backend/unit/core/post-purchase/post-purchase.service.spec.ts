import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import axios from "axios";
import { PostPurchaseService } from "@orbmetrics/core/post-purchase/post-purchase.service";
import { MlRateLimitError } from "@orbmetrics/core/integrations/mercadolivre/errors/ml-rate-limit.error";

function claim(overrides: Record<string, unknown> = {}) {
  return {
    externalClaimId: "claim-1",
    resource: "/claims/1",
    status: "opened",
    stage: "claim",
    type: "return",
    reasonId: "reason",
    relatedEntities: null,
    raw: { safe: true },
    dateCreated: new Date("2026-08-01T00:00:00.000Z"),
    lastUpdated: new Date("2026-08-20T00:00:00.000Z"),
    ...overrides,
  } as never;
}

function createHarness(options: {
  account?: Record<string, unknown> | null;
  integration?: Record<string, (...args: any[]) => unknown>;
  repository?: Record<string, (...args: any[]) => unknown>;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const integration = new Proxy(options.integration ?? {}, {
    get: (source, method: string) => method === "then" ? undefined : async (...args: unknown[]) => {
      calls.push({ target: "integration", method, args });
      if (method in source) return source[method](...args);
      if (method === "getPostPurchaseClaim") return claim();
      if (method === "getPostPurchaseClaimReturns") return [];
      if (method === "searchPostPurchaseClaims") return { claims: [], total: 0, offset: 0, limit: 100 };
      return undefined;
    },
  });
  const account = options.account === undefined ? {
    id: "account-1", userId: "user-1", marketplace: "MERCADO_LIVRE", externalId: "seller-1",
  } : options.account;
  const accountRepository = { findById: async () => account };
  const repository = new Proxy(options.repository ?? {}, {
    get: (source, method: string) => async (...args: unknown[]) => {
      calls.push({ target: "repository", method, args });
      if (method in source) return source[method](...args);
      if (method === "persistClaimWithReturns") return true;
      if (method === "findClaimByExternalId") return null;
      return undefined;
    },
  });
  const service = new PostPurchaseService(
    { resolve: () => integration } as never,
    accountRepository as never,
    repository as never,
  );
  return { calls, service };
}

describe("PostPurchaseService", () => {
  it("sincroniza claim sem sinal de devolução sem consultar returns", async () => {
    const { calls, service } = createHarness({
      integration: { getPostPurchaseClaim: () => claim({ type: "mediation", relatedEntities: null }) },
    });
    assert.deepEqual(await service.syncClaim("account-1", "claim-1"), {
      claimId: "claim-1", returnedOrderExternalIds: [],
    });
    assert.equal(calls.some((call) => call.method === "getPostPurchaseClaimReturns"), false);
    const persisted = calls.find((call) => call.method === "persistClaimWithReturns")!.args[0] as any;
    assert.deepEqual(persisted.raw, { safe: true });
  });

  it("materializa returns explícitos, fallback de resource e deduplica pedidos ativos", async () => {
    const returns = [{
      externalClaimId: "claim-1",
      externalReturnId: "return-1",
      resourceType: "return",
      resourceId: "resource-1",
      subtype: "low_cost",
      status: "closed",
      statusMoney: "refunded",
      refundAt: new Date("2026-08-20T00:00:00.000Z"),
      orders: [
        { orderExternalId: "order-1", itemId: "MLB1", variationId: "1", contextType: "claim", totalQuantity: 2, returnQuantity: 1 },
        { orderExternalId: "order-1" },
      ],
      raw: { return: true },
      dateCreated: null,
      dateClosed: null,
      lastUpdated: null,
    }, {
      externalClaimId: "claim-1",
      externalReturnId: "return-2",
      resourceType: "order",
      resourceId: "order-2",
      status: "opened",
      orders: [],
    }, {
      externalClaimId: "claim-1",
      externalReturnId: "return-empty",
      resourceType: "shipment",
      resourceId: "shipment-1",
      orders: [],
    }];
    const { calls, service } = createHarness({
      integration: {
        getPostPurchaseClaim: () => claim({ type: " RETURNS " }),
        getPostPurchaseClaimReturns: () => returns,
      },
    });
    const result = await service.syncClaim("account-1", "claim-1");
    assert.deepEqual(result.returnedOrderExternalIds.sort(), ["order-1", "order-2"]);
    const rows = calls.find((call) => call.method === "persistClaimWithReturns")!.args[1] as any[];
    assert.equal(rows.length, 3);
    assert.equal(rows[0].postPurchaseClaimId, undefined);
    assert.equal(rows[0].returnQuantity, 1);
  });

  it("detecta sinal de return aninhado nas entidades relacionadas", async () => {
    const { calls, service } = createHarness({
      integration: {
        getPostPurchaseClaim: () => claim({ type: null, relatedEntities: { level: ["other", { kind: " Return " }] } }),
      },
    });
    await service.syncClaim("account-1", "claim-1");
    assert.equal(calls.some((call) => call.method === "getPostPurchaseClaimReturns"), true);
  });

  it("reconcilia páginas, pula claim inalterada e acumula falhas", async () => {
    let search = 0;
    const { service } = createHarness({
      integration: {
        searchPostPurchaseClaims: (_id, input) => {
          search += 1;
          if (input.status === "opened" && input.offset === 0) {
            return { claims: [claim({ externalClaimId: "same" }), claim({ externalClaimId: "without-return", lastUpdated: null })], total: 3, offset: 0, limit: 2 };
          }
          if (input.status === "opened") {
            return { claims: [claim({ externalClaimId: "failure" })], total: 3, offset: 2, limit: 2 };
          }
          return { claims: [], total: 0, offset: 0, limit: 2 };
        },
        getPostPurchaseClaim: (_id, id) => {
          if (id === "failure") {
            const error = new axios.AxiosError("provider failed");
            (error as any).response = { status: 502 };
            throw error;
          }
          return claim({ externalClaimId: id, type: "mediation", relatedEntities: null });
        },
      },
      repository: {
        findClaimByExternalId: (_id, id) => id === "same"
          ? { lastUpdated: new Date("2026-08-21T00:00:00.000Z"), returnsSyncedVersion: new Date("2026-08-21T00:00:00.000Z") }
          : null,
      },
    });
    const dateTo = new Date("2026-08-21T00:00:00.000Z");
    const result = await service.reconcileUpdatedClaims("account-1", {
      daysBack: 0, dateTo, dateField: "date_created", pageLimit: 500,
    });
    assert.equal(search, 3);
    assert.equal(result.pagesFetched, 3);
    assert.equal(result.claimsSeen, 3);
    assert.equal(result.claimsSkippedUnchanged, 1);
    assert.equal(result.claimsSynced, 1);
    assert.equal(result.claimsWithoutReturn, 1);
    assert.deepEqual(result.failures, [{ claimId: "failure", error: "provider failed", statusCode: 502 }]);
    assert.equal(result.windowFrom.getTime(), dateTo.getTime() - 86_400_000);
  });

  it("propaga rate limit e recusa conta inexistente", async () => {
    await assert.rejects(createHarness({ account: null }).service.syncClaim("missing", "claim"),
      (error) => (error as any).getStatus?.() === 404);

    const rateLimit = new MlRateLimitError("claims_search");
    const { service } = createHarness({
      integration: {
        searchPostPurchaseClaims: () => ({ claims: [claim()], total: 1, offset: 0, limit: 100 }),
        getPostPurchaseClaim: () => { throw rateLimit; },
      },
    });
    await assert.rejects(service.reconcileUpdatedClaims("account-1"), (error) => error === rateLimit);
  });
  it("falha de returns preserva erro e reconcile reprocessa legado sem checkpoint", async () => {
    const rateLimit = new MlRateLimitError("returns"); let fail = true;
    const { service, calls } = createHarness({
      integration: {
        getPostPurchaseClaimReturns: () => { if (fail) throw rateLimit; return []; },
        searchPostPurchaseClaims: (_id, input) => ({ claims: input.status === "opened" ? [claim()] : [], total: input.status === "opened" ? 1 : 0, offset: 0, limit: 100 }),
      },
      repository: { findClaimByExternalId: () => ({ lastUpdated: new Date("2026-08-20"), returnsSyncedVersion: null }) },
    });
    await assert.rejects(service.syncClaim("account-1", "claim-1"), error => error === rateLimit);
    assert.equal(calls.filter(c => c.method === "persistClaimWithReturns").length, 0);
    fail = false;
    const result = await service.reconcileUpdatedClaims("account-1");
    assert.equal(result.claimsSkippedUnchanged, 0);
    assert.equal(calls.filter(c => c.method === "getPostPurchaseClaimReturns").length, 2);
    assert.equal(calls.filter(c => c.method === "persistClaimWithReturns").length, 1);
  });
  it("sem versão não pula e persistência recusada não informa retorno como gravado", async () => {
    const { service } = createHarness({
      integration: {
        searchPostPurchaseClaims: (_id, input) => ({ claims: input.status === "opened" ? [claim({lastUpdated: null})] : [], total: input.status === "opened" ? 1 : 0, offset: 0, limit: 100 }),
        getPostPurchaseClaimReturns: () => [{ externalClaimId: "claim-1", externalReturnId: "r", status: "opened", orders: [{orderExternalId: "o"}] }],
      },
      repository: { findClaimByExternalId: () => ({ returnsSyncedVersion: new Date("2026-08-20") }), persistClaimWithReturns: () => false },
    });
    const result = await service.reconcileUpdatedClaims("account-1");
    assert.equal(result.claimsSkippedUnchanged, 0); assert.equal(result.returnsFetched, 0);
    assert.deepEqual(result.returnedOrderExternalIds, []);
  });

  it("reprocessa marcador divergente da versão persistida ou anterior à versão remota", async () => {
    const current = new Date("2026-08-20T00:00:00.000Z");
    const old = new Date("2026-08-19T00:00:00.000Z");
    for (const existing of [
      { lastUpdated: old, returnsSyncedVersion: current },
      { lastUpdated: null, returnsSyncedVersion: current },
      { lastUpdated: current, returnsSyncedVersion: old },
      { lastUpdated: old, returnsSyncedVersion: old },
    ]) {
      const { service, calls } = createHarness({
        integration: {
          searchPostPurchaseClaims: (_id, input) => ({ claims: input.status === "opened" ? [claim()] : [], total: input.status === "opened" ? 1 : 0, offset: 0, limit: 100 }),
        },
        repository: { findClaimByExternalId: () => existing },
      });
      const result = await service.reconcileUpdatedClaims("account-1");
      assert.equal(result.claimsSkippedUnchanged, 0);
      assert.equal(calls.filter(call => call.method === "persistClaimWithReturns").length, 1);
    }
  });

});

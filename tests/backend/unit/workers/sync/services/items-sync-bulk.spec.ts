import * as assert from "node:assert/strict";
import { it } from "node:test";
import { Marketplace } from "@prisma/client";
import { MercadoLivreApiService } from "@orbmetrics/core/integrations/mercadolivre/mercadolivre-api.service";
import { MercadoLivreIntegration } from "@orbmetrics/core/integrations/mercadolivre/mercadolivre.integration";
import { ItemsSyncService } from "@orbmetrics/workers/sync/services/items-sync.service";

type BulkEntry = {
  id: string;
  status_code: number;
  body?: {
    id: string;
    title: string;
    price: number;
    currency_id: string;
    status: string;
    thumbnail: string;
    category_id: string;
    permalink: string;
    available_quantity: number;
    sold_quantity: number;
  };
};

const ACCOUNT_ID = "synthetic-ml-account";
const SELLER_ID = "synthetic-seller";
const USER_ID = "synthetic-user";
const ITEM_IDS = ["MLB-A", "MLB-B"];

function entry(id: string): BulkEntry {
  return {
    id,
    status_code: 200,
    body: {
      id,
      title: `Synthetic item ${id}`,
      price: 120,
      currency_id: "BRL",
      status: "active",
      thumbnail: `https://example.test/${id}.jpg`,
      category_id: "MLB-SYNTHETIC",
      permalink: `https://example.test/items/${id}`,
      available_quantity: 2,
      sold_quantity: 1,
    },
  };
}

function createFixture(responses: unknown[]) {
  const account = {
    id: ACCOUNT_ID,
    userId: USER_ID,
    externalId: SELLER_ID,
    marketplace: Marketplace.MERCADO_LIVRE,
  };
  const persisted: Array<Record<string, unknown>> = [];
  const accountUpdates: Array<Record<string, unknown>> = [];
  const activities: string[] = [];
  const requests: Array<{
    url: string;
    params?: Record<string, unknown>;
    accountId?: string;
  }> = [];
  const throttledAccountIds: string[] = [];
  const integrationErrors: unknown[] = [];

  const api = new MercadoLivreApiService(
    {} as never,
    {} as never,
    {
      throttle: async (marketplaceAccountId: string) => {
        throttledAccountIds.push(marketplaceAccountId);
      },
    } as never,
    {} as never,
    {
      get: async (
        url: string,
        config: { params?: Record<string, unknown> },
        options: { marketplaceAccountId?: string },
      ) => {
        requests.push({
          url,
          params: config.params,
          accountId: options.marketplaceAccountId,
        });
        return { data: responses.shift() };
      },
    } as never,
  );
  const integration = new MercadoLivreIntegration({} as never, api);
  const getItemsBatch = integration.getItemsBatch.bind(integration);
  integration.getItemsBatch = async (token, itemIds, marketplaceAccountId) => {
    try {
      return await getItemsBatch(token, itemIds, marketplaceAccountId);
    } catch (error) {
      integrationErrors.push(error);
      throw error;
    }
  };
  integration.getValidToken = async () => "synthetic-access-token";
  integration.searchItemsPage = async () => ({
    itemIds: ITEM_IDS,
    total: ITEM_IDS.length,
    limit: ITEM_IDS.length,
  });
  integration.listAutomatedPricingItemIds = async () => new Set<string>();

  const service = new ItemsSyncService(
    { resolve: () => integration } as never,
    {
      findById: async () => account,
      update: async (_marketplaceAccountId: string, update: object) => {
        activities.push("account-update");
        accountUpdates.push(update as Record<string, unknown>);
      },
    } as never,
    {
      findExistingExternalIds: async () => new Set<string>(),
      upsertMany: async (rows: Array<Record<string, unknown>>) => {
        activities.push("upsert-many");
        persisted.push(...rows);
      },
      updatePriceAutomationStateForAccount: async () => ({
        automatedItems: 0,
        totalItems: 0,
      }),
    } as never,
    {} as never,
    {} as never,
    {
      recordListingPackages: async () => {
        activities.push("record-packages");
      },
    } as never,
  );

  return {
    service,
    persisted,
    accountUpdates,
    activities,
    requests,
    throttledAccountIds,
    integrationErrors,
  };
}

it("items-sync propagates an incomplete bulk error without writes, then persists A/B on retry", async () => {
  const fixture = createFixture([
    [entry("MLB-A")],
    [entry("MLB-B"), entry("MLB-A")],
  ]);

  await assert.rejects(
    fixture.service.syncItemsIncremental(
      ACCOUNT_ID,
      Marketplace.MERCADO_LIVRE,
    ),
    (error: unknown) => {
      assert.equal(error, fixture.integrationErrors[0]);
      assert.ok(error instanceof Error);
      assert.equal(error.message, "Resposta inválida do bulk de itens");
      assert.equal(
        (error as Error & { getStatus?: () => number }).getStatus?.(),
        502,
      );
      return true;
    },
  );
  assert.equal(fixture.persisted.length, 0);
  assert.equal(fixture.activities.length, 0);
  assert.equal(fixture.accountUpdates.length, 0);

  const result = await fixture.service.syncItemsIncremental(
    ACCOUNT_ID,
    Marketplace.MERCADO_LIVRE,
  );

  assert.deepEqual(result, { processed: 2, failures: [] });
  assert.deepEqual(
    fixture.persisted.map((item) => item.externalId).sort(),
    ITEM_IDS,
  );
  assert.ok(
    fixture.persisted.every(
      (item) =>
        item.marketplaceAccountId === ACCOUNT_ID && item.userId === USER_ID,
    ),
  );
  assert.equal(fixture.accountUpdates.length, 1);
  assert.ok(
    fixture.activities.indexOf("upsert-many") <
      fixture.activities.indexOf("account-update"),
  );
  assert.deepEqual(
    fixture.requests.map((request) => request.url),
    [
      "https://api.mercadolibre.com/items/bulk",
      "https://api.mercadolibre.com/items/bulk",
    ],
  );
  assert.deepEqual(fixture.throttledAccountIds, [ACCOUNT_ID, ACCOUNT_ID]);
});

it("items-sync preserves an explicit 404 failure without fabricating an item", async () => {
  const fixture = createFixture([
    [
      entry("MLB-A"),
      { id: "MLB-B", status_code: 404, body: { message: "Not found" } },
    ],
  ]);

  const result = await fixture.service.syncItemsIncremental(
    ACCOUNT_ID,
    Marketplace.MERCADO_LIVRE,
  );

  assert.deepEqual(
    fixture.persisted.map((item) => item.externalId),
    ["MLB-A"],
  );
  assert.equal(result.processed, 1);
  assert.deepEqual(result.failures, [
    {
      externalId: "MLB-B",
      statusCode: 404,
      error: "Not found",
      retryable: false,
    },
  ]);
});

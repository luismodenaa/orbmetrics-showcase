import * as assert from "node:assert/strict";
import { it } from "node:test";
import { ONBOARDING_PHASES } from "@orbmetrics/core";
import { MercadoLivreApiService } from "@orbmetrics/core/integrations/mercadolivre/mercadolivre-api.service";
import { OnboardingItemsMultigetPhase } from "@orbmetrics/workers/sync/services/onboarding-phases/items-multiget.phase";

const account = {
  id: "account",
  userId: "user",
  externalId: "seller",
  marketplace: "MERCADO_LIVRE",
};
const state = {
  currentPhase: ONBOARDING_PHASES.ITEMS_MULTIGET,
  itemsMultigetIndex: 0,
  itemIdsBuffer: ["MLB1", "MLB2"],
};

function row(id: string, statusCode = 200) {
  return {
    id,
    status_code: statusCode,
    body: {
      id,
      title: id,
      price: 1,
      currency_id: "BRL",
      status: "active",
      available_quantity: 1,
      sold_quantity: 0,
    },
  };
}

function assertInvalidBulkError(error: unknown): boolean {
  assert.ok(error instanceof Error);
  assert.equal(
    (error as Error & { getStatus?: () => number }).getStatus?.(),
    502,
  );
  assert.equal(error.message, "Resposta inválida do bulk de itens");
  return true;
}

function createFixture(responses: unknown[]) {
  const saved: unknown[] = [];
  const persisted: Array<{ externalId: string }> = [];
  const reportedFailures: unknown[] = [];
  const events: string[] = [];
  const phase = new OnboardingItemsMultigetPhase(
    {
      upsertMany: async (rows: Array<{ externalId: string }>) => {
        persisted.push(...rows);
        events.push("persist");
      },
      updatePriceAutomationStateForAccount: async () => ({
        automatedItems: 0,
        totalItems: 0,
      }),
    } as never,
    {
      checkpoint: async (_id: string, update: object) => {
        saved.push(update);
        events.push("checkpoint");
        return { ...state, ...update };
      },
    } as never,
    { recordSafe: async () => undefined } as never,
    {
      reportUnitPartialFailures: async (input: unknown) => {
        reportedFailures.push(input);
      },
    } as never,
  );
  const api = new MercadoLivreApiService(
    {} as never,
    {} as never,
    { throttle: async () => undefined } as never,
    {} as never,
    {
      get: async () => ({ data: responses.shift() }),
    } as never,
  );
  const integration = {
    getValidToken: async () => "synthetic",
    getItemsBatch: (token: string, ids: string[], id: string) =>
      api.getItemsBatchDetailed(token, ids, id),
    listAutomatedPricingItemIds: async () => new Set<string>(),
  };

  return { phase, integration, saved, persisted, reportedFailures, events };
}

it("lote parcial não persiste nem avança; resposta completa retoma e persiste ambos", async () => {
  const fixture = createFixture([
    [row("MLB1")],
    [row("MLB2"), row("MLB1")],
  ]);

  await assert.rejects(
    fixture.phase.run(
      account as never,
      fixture.integration as never,
      state as never,
    ),
    /Resposta inválida/,
  );
  assert.equal(fixture.saved.length, 0);
  assert.equal(fixture.persisted.length, 0);
  assert.equal(fixture.reportedFailures.length, 0);

  await fixture.phase.run(
    account as never,
    fixture.integration as never,
    state as never,
  );
  assert.deepEqual(
    fixture.persisted.map((item) => item.externalId).sort(),
    ["MLB1", "MLB2"],
  );
  assert.equal(fixture.saved.length, 1);
  assert.deepEqual(fixture.events, ["persist", "checkpoint"]);
  assert.equal(
    (fixture.saved[0] as { itemsMultigetIndex: number }).itemsMultigetIndex,
    1,
  );
});

for (const statusCode of [201, 206, 302, 100]) {
  it(`status_code ${statusCode} rejeita o lote antes de persistir ou avançar checkpoint`, async () => {
    const fixture = createFixture([
      [row("MLB1"), row("MLB2", statusCode)],
    ]);

    await assert.rejects(
      fixture.phase.run(
        account as never,
        fixture.integration as never,
        state as never,
      ),
      assertInvalidBulkError,
    );
    assert.equal(fixture.persisted.length, 0);
    assert.equal(fixture.saved.length, 0);
    assert.equal(fixture.reportedFailures.length, 0);
  });
}

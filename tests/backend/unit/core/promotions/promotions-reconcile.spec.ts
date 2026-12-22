import * as assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { Marketplace } from "@prisma/client";
import { MlRateLimitError } from "@orbmetrics/core/integrations/mercadolivre/errors/ml-rate-limit.error";
import { PromotionsService } from "@orbmetrics/core/promotions/promotions.service";

interface PromotionSummary {
  id: string;
  type: string;
  status: string;
  name: string;
  start_date: string | null;
  finish_date: string | null;
  deadline_date: string | null;
  sub_type: string | null;
  benefits: null;
}

function summary(id: string): PromotionSummary {
  return {
    id,
    type: "DEAL",
    status: "started",
    name: id,
    start_date: "2026-06-01T00:00:00.000Z",
    finish_date: "2026-06-30T23:59:59.000Z",
    deadline_date: null,
    sub_type: null,
    benefits: null,
  };
}

function createPromotionsHarness(input: {
  promotions: PromotionSummary[];
  detailsError?: (promotionId: string) => Error | null;
  details?: (promotionId: string) => Promise<PromotionSummary>;
  itemsForStatus?: (statusItem: string | undefined) => unknown[];
}) {
  const deletedKeepLists: string[][] = [];
  const promotionInputs: Array<Record<string, unknown>> = [];
  const itemInputs: Array<Array<Record<string, unknown>>> = [];

  const getPromotionDetails = mock.fn(
    async (
      _accountId: string,
      promotionId: string,
    ): Promise<PromotionSummary> => {
      if (input.details) return input.details(promotionId);
      const error = input.detailsError?.(promotionId);
      if (error) throw error;
      return input.promotions.find((promotion) => promotion.id === promotionId)!;
    },
  );
  const getPromotionItems = mock.fn(
    async (
      _accountId: string,
      _promotionId: string,
      _promotionType: string,
      options: { statusItem?: string },
    ) => ({
      results: input.itemsForStatus?.(options.statusItem) ?? [],
      paging: {},
    }),
  );
  const upsertPromotion = mock.fn(async (promotionInput: Record<string, unknown>) => {
    promotionInputs.push(promotionInput);
    return {
      id: `internal-${promotionInput.mlId}`,
      ...promotionInput,
      marketplace: Marketplace.MERCADO_LIVRE,
      createdAt: new Date("2026-06-01T00:00:00.000Z"),
      updatedAt: new Date("2026-06-01T00:00:00.000Z"),
    };
  });
  const upsertPromotionItems = mock.fn(
    async (_promotionId: string, inputs: Array<Record<string, unknown>>) => {
      itemInputs.push(inputs);
    },
  );
  const deleteMissingByAccount = mock.fn(
    async (_accountId: string, idsToKeep: string[]) => {
      deletedKeepLists.push(idsToKeep);
    },
  );
  const upsertOfferHistories = mock.fn(async () => undefined);

  const service = new PromotionsService(
    {
      resolve: () => ({
        listUserPromotions: async () => ({
          results: input.promotions,
          paging: { total: input.promotions.length },
        }),
        getPromotionDetails,
        getPromotionItems,
      }),
    } as never,
    {
      findById: async () => ({
        id: "account-1",
        userId: "user-1",
        marketplace: Marketplace.MERCADO_LIVRE,
        externalId: "seller-1",
      }),
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {
      upsertPromotion,
      upsertPromotionItems,
      deleteMissingByAccount,
    } as never,
    {} as never,
    { upsertOfferHistories } as never,
  );

  return {
    service,
    deletedKeepLists,
    promotionInputs,
    itemInputs,
    getPromotionDetails,
    getPromotionItems,
    upsertPromotion,
    upsertPromotionItems,
    deleteMissingByAccount,
    upsertOfferHistories,
  };
}

describe("PROMO-001/002 | reconcile seguro de promotions", () => {
  it("reutiliza uma sincronização concorrente da mesma promoção", async () => {
    let releaseDetails!: (value: PromotionSummary) => void;
    const pendingDetails = new Promise<PromotionSummary>((resolve) => {
      releaseDetails = resolve;
    });
    const harness = createPromotionsHarness({
      promotions: [summary("PROMO-BURST")],
      details: async () => pendingDetails,
    });

    const first = harness.service.syncSinglePromotionDetailed(
      "account-1",
      "PROMO-BURST",
      "DEAL",
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    const second = harness.service.syncSinglePromotionDetailed(
      "account-1",
      "PROMO-BURST",
      "DEAL",
    );
    releaseDetails(summary("PROMO-BURST"));

    const [firstResult, secondResult] = await Promise.all([first, second]);

    assert.equal(firstResult.promotion?.id, "PROMO-BURST");
    assert.equal(secondResult.promotion?.id, "PROMO-BURST");
    assert.equal(harness.getPromotionDetails.mock.callCount(), 1);
    assert.equal(harness.upsertPromotion.mock.callCount(), 1);
    assert.equal(harness.upsertPromotionItems.mock.callCount(), 1);
  });

  it("libera o single-flight depois de falha para permitir nova tentativa", async () => {
    let attempt = 0;
    const harness = createPromotionsHarness({
      promotions: [summary("PROMO-RETRY")],
      detailsError: () => {
        attempt += 1;
        return attempt === 1 ? new Error("provider temporarily unavailable") : null;
      },
    });

    const first = await harness.service.syncSinglePromotionDetailed(
      "account-1",
      "PROMO-RETRY",
      "DEAL",
    );
    const second = await harness.service.syncSinglePromotionDetailed(
      "account-1",
      "PROMO-RETRY",
      "DEAL",
    );

    assert.ok(first.failure);
    assert.equal(second.promotion?.id, "PROMO-RETRY");
    assert.equal(harness.getPromotionDetails.mock.callCount(), 2);
    assert.equal(harness.upsertPromotion.mock.callCount(), 1);
  });

  it("mantém todos os IDs retornados mesmo quando uma promoção falha", async () => {
    const harness = createPromotionsHarness({
      promotions: [summary("PROMO-OK"), summary("PROMO-FAIL")],
      detailsError: (promotionId) =>
        promotionId === "PROMO-FAIL"
          ? new Error("provider temporarily unavailable")
          : null,
    });

    const result = await harness.service.reconcileFromML("account-1");

    assert.equal(result.synced, 1);
    assert.deepEqual(result.syncedPromotionIds, ["PROMO-OK"]);
    assert.equal(result.failures.length, 1);
    assert.equal(result.failures[0]?.promotionId, "PROMO-FAIL");
    assert.deepEqual(harness.deletedKeepLists, [
      ["PROMO-OK", "PROMO-FAIL"],
    ]);
    assert.equal(harness.upsertPromotion.mock.callCount(), 1);
  });

  it("propaga MlRateLimitError e não executa limpeza destrutiva", async () => {
    const rateLimitError = new MlRateLimitError("promotion_details");
    const harness = createPromotionsHarness({
      promotions: [summary("PROMO-RATE-LIMIT")],
      detailsError: () => rateLimitError,
    });

    await assert.rejects(
      harness.service.reconcileFromML("account-1"),
      (error: unknown) => error === rateLimitError,
    );

    assert.equal(harness.deleteMissingByAccount.mock.callCount(), 0);
    assert.equal(harness.upsertPromotion.mock.callCount(), 0);
  });

  it("não mistura campos de participações diferentes ao deduplicar item", async () => {
    const candidateItem = {
      id: "MLB-1",
      status: "candidate",
      offer_id: "offer-candidate",
      original_price: 100,
      price: 70,
      seller_percentage: 30,
    };
    const activeItem = {
      id: "MLB-1",
      status: "started",
      offer_id: "offer-active",
      original_price: 100,
      price: 85,
      seller_percentage: 15,
    };
    const harness = createPromotionsHarness({
      promotions: [summary("PROMO-DEDUP")],
      itemsForStatus: (statusItem) =>
        statusItem === undefined
          ? [candidateItem]
          : statusItem === "active"
            ? [activeItem]
            : [],
    });

    const result = await harness.service.reconcileFromML("account-1");

    assert.equal(result.synced, 1);
    assert.equal(harness.itemInputs.length, 1);
    assert.deepEqual(
      {
        length: harness.itemInputs[0]?.length,
        status: harness.itemInputs[0]?.[0]?.status,
        offerId: harness.itemInputs[0]?.[0]?.offerId,
        dealPrice: harness.itemInputs[0]?.[0]?.dealPrice,
        sellerPercent: harness.itemInputs[0]?.[0]?.sellerPercent,
      },
      {
        length: 1,
        status: "started",
        offerId: "offer-active",
        dealPrice: 85,
        sellerPercent: 15,
      },
    );
  });
});

import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { PromotionsService } from "@orbmetrics/core/promotions/promotions.service";
import { MlRateLimitError } from "@orbmetrics/core/integrations/mercadolivre/errors/ml-rate-limit.error";

function serviceWith(options: { items?: any; cache?: any } = {}) {
  return new PromotionsService({} as never, {} as never, (options.items ?? {}) as never, {} as never, (options.cache ?? {}) as never, {} as never, {} as never, {} as never) as any;
}
const date = "2026-08-21T12:00:00.000Z";
const baseItem = { id: "MLB", status: "candidate" };

describe("PromotionsService | helpers de domínio", () => {
  it("detecta coparticipação e agrupa participações por item", () => {
    const service = serviceWith();
    assert.equal(service.promotionHasMeliCoparticipation({ benefitMeliPercent: 1, items: [] }), true);
    assert.equal(service.promotionHasMeliCoparticipation({ benefitMeliPercent: null, items: [{ meliPercent: 1 }] }), true);
    assert.equal(service.promotionHasMeliCoparticipation({ benefitMeliPercent: null, items: [{ meliPercent: null }] }), false);
    const promotion = { mlId: "p", name: "P", status: "started", startDate: new Date(date), finishDate: null, benefitMeliPercent: 5, benefitSellerPercent: 6 };
    const map = service.buildSellerCampaignParticipationMap([
      { mlItemId: "MLB", status: "active", originalPrice: 100, dealPrice: 90, discountPercent: 10, meliPercent: null, sellerPercent: null, promotion },
      { mlItemId: "MLB", status: "paused", originalPrice: 100, dealPrice: 80, discountPercent: 20, meliPercent: 2, sellerPercent: 3, promotion },
    ]);
    assert.equal(map.get("MLB").length, 2); assert.equal(map.get("MLB")[0].meliPercent, 5); assert.equal(map.get("MLB")[1].sellerPercent, 3);
    const empty = service.buildSellerCampaignParticipationMap([{
      mlItemId: "EMPTY",
      status: "active",
      originalPrice: null,
      dealPrice: null,
      discountPercent: null,
      meliPercent: null,
      sellerPercent: null,
      promotion: { ...promotion, startDate: null, benefitMeliPercent: null, benefitSellerPercent: null },
    }]).get("EMPTY")[0];
    assert.deepEqual(
      [empty.meliPercent, empty.sellerPercent, empty.startDate, empty.finishDate],
      [null, null, null, null],
    );
  });

  it("mapeia promoção por contagem, itens ou ausência e benefícios opcionais", () => {
    const service = serviceWith();
    const base = { mlId: "p", marketplaceAccountId: "a", marketplace: Marketplace.MERCADO_LIVRE, type: "DEAL", status: "started", startDate: new Date(date), finishDate: null, deadlineDate: null, name: "P", subType: null, benefitType: null, benefitMeliPercent: null, benefitSellerPercent: null };
    assert.equal(service.mapPromotion({ ...base, _count: { items: 2 } }).has_participation, true);
    assert.equal(service.mapPromotion({ ...base, items: [{ status: "active" }, { status: "removed" }] }).has_participation, true);
    assert.equal(service.mapPromotion(base).has_participation, false);
    assert.equal(service.mapPromotion({ ...base, startDate: null, _count: undefined }).start_date, null);
    assert.deepEqual(service.mapPromotion({ ...base, benefitType: "REBATE" }).benefits, { type: "REBATE" });
    assert.equal(service.mapPromotion({ ...base, benefitType: "REBATE", benefitMeliPercent: 10 }).benefits.meli_percent, 10);
    assert.equal(service.mapPromotion({ ...base, benefitSellerPercent: 5 }).benefits.seller_percent, 5);
  });

  it("resolve preços por modo, status, valor fixo e percentual", () => {
    const service = serviceWith();
    const cases = [
      [{ ...baseItem, original_price: 100, price: 80 }, "SMART", 10, 10, 80],
      [{ ...baseItem, original_price: 100, suggested_discounted_price: 70 }, "MARKETPLACE_CAMPAIGN", null, null, 70],
      [{ ...baseItem, original_price: 100 }, "PRICE_MATCHING_1", 10, 20, 70],
      [{ ...baseItem, price: 100 }, "PRE_NEGOTIATED", null, null, 0],
      [{ ...baseItem, original_price: 100, suggested_discounted_price: 90 }, "DEAL", null, null, 0],
      [{ ...baseItem, original_price: 100, price: 90 }, "LIGHTNING", null, null, 90],
      [{ ...baseItem, original_price: 100, fixed_amount: 20 }, "SELLER_CAMPAIGN", null, null, 80],
      [{ ...baseItem, original_price: 100, fixed_percentage: 25 }, "SELLER_CAMPAIGN", null, null, 75],
      [{ ...baseItem, original_price: 100 }, "SELLER_CAMPAIGN", null, null, 0],
      [{ ...baseItem, price: 50 }, "SMART", null, null, 0],
      [{ ...baseItem }, "DEAL", null, null, 0],
      [{ ...baseItem, status: "active", price: 50 }, "DEAL", null, null, 50],
      [{ ...baseItem, status: "active" }, "DEAL", null, null, 0],
    ] as const;
    for (const [item, type, meli, seller, expected] of cases) assert.equal(service.resolvePromotionItemPrices(item, type, meli, seller).dealPrice, expected);
    for (const type of ["MARKETPLACE_CAMPAIGN", "SMART", "PRICE_MATCHING_X", "PRE_NEGOTIATED", "UNHEALTHY_STOCK"]) assert.equal(service.resolvePromotionPriceMode(type), "marketplace_defined");
    for (const type of ["LIGHTNING", "DOD"]) assert.equal(service.resolvePromotionPriceMode(type), "marketplace_suggested");
    assert.equal(service.resolvePromotionPriceMode("DEAL"), "seller_defined");
  });

  it("calcula desconto e prioridades para todos os estados", () => {
    const service = serviceWith();
    assert.equal(service.resolvePromotionItemDiscountPercent({ fixed_percentage: 12.34 }, 100, 80), 12.3);
    assert.equal(service.resolvePromotionItemDiscountPercent({ fixed_amount: 20 }, 100, 80), 20);
    assert.equal(service.resolvePromotionItemDiscountPercent({}, 0, 0), 0);
    assert.equal(service.resolvePromotionItemDiscountPercent({}, 100, 80), 20);
    const statuses = ["candidate", "pending", "started", "active", "finished", "unknown"];
    for (const promotion of ["pending", "candidate", "started", "active", "finished", "other"]) for (const status of statuses) assert.equal(typeof service.promotionItemStatusPriority(status, promotion), "number");
    assert.equal(service.shouldReplacePromotionItem({ status: "finished" }, { status: "candidate" }, "pending"), true);
    assert.equal(service.shouldReplacePromotionItem({ status: "candidate" }, { status: "finished" }, "pending"), false);
  });

  it("valida sobreposição temporal e escolhe datas da promoção/itens", () => {
    const service = serviceWith(); const start = new Date("2026-08-10"); const finish = new Date("2026-08-20");
    assert.equal(service.promotionItemOverlapsWindow({ start_date: "2026-08-01", finish_date: "2026-08-09" }, start, finish), false);
    assert.equal(service.promotionItemOverlapsWindow({ start_date: "2026-08-21", finish_date: "2026-08-22" }, start, finish), false);
    assert.equal(service.promotionItemOverlapsWindow({}, start, finish), true);
    assert.equal(service.resolvePromotionStartDate({ start_date: date }, []).toISOString(), date);
    assert.equal(service.resolvePromotionStartDate({}, [{ start_date: "2026-08-03" }, { start_date: "2026-08-01" }]).toISOString().slice(0, 10), "2026-08-01");
    assert.equal(service.resolvePromotionStartDate({}, []), null);
    assert.equal(service.resolvePromotionFinishDate({ finish_date: date }, []).toISOString(), date);
    assert.equal(service.resolvePromotionFinishDate({}, [{ finish_date: "2026-08-03" }, { end_date: "2026-08-05" }]).toISOString().slice(0, 10), "2026-08-05");
    assert.equal(service.resolvePromotionFinishDate({}, []), null);
    assert.equal(service.parseOptionalPromotionDate(null), null); assert.equal(service.parseOptionalPromotionDate("bad"), null);
  });

  it("mapeia inputs do provider com fallbacks e histórico estável", () => {
    const service = serviceWith();
    const promotion = { id: "db", mlId: "p", type: "SMART", startDate: new Date(date), finishDate: new Date(date), benefitMeliPercent: 5, benefitSellerPercent: 6 };
    const items = [{ ...baseItem, offer_id: "offer", ref_id: "ref", original_price: 100, price: 90, stock: { min: 1, max: 2, remaining_stock: 1 } }];
    const mapped = service.mapMLItemsToInputs(items, "db", "a", "SMART", { meli_percent: 5, seller_percent: 6 });
    assert.equal(mapped[0].stockMax, 2); assert.equal(mapped[0].meliPercent, 5);
    const history = service.mapMLItemsToOfferHistoryInputs({ items, promotion, marketplaceAccountId: "a", userId: "u", marketplace: Marketplace.MERCADO_LIVRE, source: "sync" });
    assert.equal(history[0].historyKey, "a:p:SMART:MLB:offer");
    assert.equal(service.buildOfferHistoryKey({ marketplaceAccountId: "a", promotionMlId: "p", promotionType: "DEAL", mlItemId: "MLB" }).endsWith("no-offer"), true);
    const promo = service.mapMLPromotionToInput({ id: "p", type: "DEAL", status: "started", benefits: {} }, "a", "u", Marketplace.MERCADO_LIVRE, items);
    assert.equal(promo.name, "p");
    assert.equal(service.mapMLPromotionToInput({ id: "empty", type: "DEAL", status: "pending" }, "a", "u", Marketplace.MERCADO_LIVRE).startDate, null);
    const emptyHistory = service.mapMLItemsToOfferHistoryInputs({
      items: [{ ...baseItem }],
      promotion: { ...promotion, benefitMeliPercent: null, benefitSellerPercent: null },
      marketplaceAccountId: "a",
      userId: "u",
      marketplace: Marketplace.MERCADO_LIVRE,
      source: "sync",
    });
    assert.deepEqual(
      [emptyHistory[0].originalPrice, emptyHistory[0].dealPrice, emptyHistory[0].discountPercent],
      [null, null, null],
    );
  });

  it("monta e valida payloads de mutação por tipo", () => {
    const service = serviceWith();
    const add = service.buildAddItemPayload({ promotionId: "p", promotionType: " lightning ", mlItemId: "MLB", dealPrice: 90, topDealPrice: 80, stock: 1 });
    assert.deepEqual({ type: add.promotion_type, price: add.deal_price, stock: add.stock }, { type: "LIGHTNING", price: 90, stock: 1 });
    const smart = service.buildAddItemPayload({ promotionId: "p", promotionType: "SMART", mlItemId: "MLB", offerId: "o" }); assert.equal(smart.offer_id, "o");
    assert.throws(() => service.buildAddItemPayload({ promotionId: "p", promotionType: "SMART", mlItemId: "MLB" }));
    assert.throws(() => service.buildAddItemPayload({ promotionId: "p", promotionType: "DEAL", mlItemId: "MLB" }));
    assert.throws(() => service.buildAddItemPayload({ promotionId: "p", promotionType: "LIGHTNING", mlItemId: "MLB", dealPrice: 1 }));
    assert.throws(() => service.buildUpdateItemPayload({ promotionId: "p", promotionType: "SELLER_COUPON_CAMPAIGN", mlItemId: "MLB" }));
    const update = service.buildUpdateItemPayload({ promotionId: "p", promotionType: "SMART", mlItemId: "MLB", offerId: "o", dealPrice: 1, topDealPrice: 2, stock: 3, removeLoyalty: true }); assert.equal(update.remove_loyalty, true);
    assert.deepEqual(
      service.buildUpdateItemPayload({ promotionId: "p", promotionType: "MARKETPLACE_CAMPAIGN", mlItemId: "MLB" }),
      { promotion_id: "p", promotion_type: "MARKETPLACE_CAMPAIGN" },
    );
    assert.deepEqual(service.buildRemoveItemInput("p", "DEAL"), { promotionId: "p", promotionType: "DEAL" });
    assert.throws(() => service.buildRemoveItemInput("p", "SMART"));
    assert.equal(service.requiresOfferId("PRICE_MATCHING_X"), true); assert.equal(service.requiresOfferId("DEAL"), false);
    assert.equal(service.requiresDealPrice("DEAL"), true); assert.equal(service.requiresDealPrice("SMART"), false);
  });

  it("valida desconto mínimo, números, cache e erro de tipo", async () => {
    let local: any = { price: 100 }; let cacheFail: unknown; const cache = { get: async () => { if (cacheFail) throw cacheFail; return { cached: true }; }, set: async () => { if (cacheFail) throw cacheFail; } };
    const service = serviceWith({ items: { findByExternalIdsForAccount: async () => local ? [local] : [] }, cache });
    await service.assertMinimumDiscountForItem("a", "MLB", {}); local = null; await service.assertMinimumDiscountForItem("a", "MLB", { dealPrice: 99 });
    local = { price: 100 }; await assert.rejects(service.assertMinimumDiscountForItem("a", "MLB", { dealPrice: 99 })); await service.assertMinimumDiscountForItem("a", "MLB", { dealPrice: 80, topDealPrice: Number.NaN });
    assert.deepEqual([service.numberFromUnknown(1), service.numberFromUnknown(" 2.5 "), service.numberFromUnknown("bad"), service.numberFromUnknown(null)], [1, 2.5, null, null]);
    assert.deepEqual(await service.safeCacheGet("k"), { cached: true }); await service.safeCacheSet("k", service.defaultMarketplaceFeeEstimate("a"));
    cacheFail = new Error("redis"); assert.equal(await service.safeCacheGet("k"), null); await service.safeCacheSet("k", service.defaultMarketplaceFeeEstimate("a"));
    cacheFail = "redis primitive"; assert.equal(await service.safeCacheGet("k"), null); await service.safeCacheSet("k", service.defaultMarketplaceFeeEstimate("a"));
    assert.equal(service.isInvalidPromotionTypeError(new Error("x")), false);
    assert.equal(service.isInvalidPromotionTypeError(Object.assign(new Error("x"), { isAxiosError: true, response: { status: 400, data: { message: "Invalid promotion type" } } })), true);
    assert.equal(service.isInvalidPromotionTypeError(Object.assign(new Error("Invalid promotion type"), { isAxiosError: true, response: { status: 500, data: "Invalid promotion type" } })), false);
    assert.equal(service.isInvalidPromotionTypeError(Object.assign(new Error("Invalid promotion type"), { isAxiosError: true })), false);
    assert.equal(service.isInvalidPromotionTypeError(Object.assign(new Error("Invalid promotion type"), { isAxiosError: true, response: { status: 400, data: {} } })), true);
  });

  it("classifica falhas e resolve detalhes com fallback de summary", async () => {
    const service = serviceWith();
    const axiosLike = (status: number | undefined, data: unknown, message = "provider") =>
      Object.assign(new Error(message), {
        isAxiosError: true,
        response: status === undefined ? undefined : { status, data },
      });

    assert.equal(service.classifyPromotionFailure(axiosLike(503, "offline"), "p").retryable, true);
    assert.equal(service.classifyPromotionFailure(axiosLike(400, { message: "invalid" }), "p", "DEAL").promotionType, "DEAL");
    assert.equal(service.classifyPromotionFailure(axiosLike(undefined, undefined, "network"), "p").statusCode, null);
    assert.equal(service.classifyPromotionFailure(new Error("local"), "p").error, "local");
    assert.equal(service.classifyPromotionFailure("primitive", "p").error, "primitive");
    assert.throws(() => service.throwPromotionProviderMutationError(axiosLike(400, { message: "invalid" })));
    const original = new Error("infra");
    assert.throws(() => service.throwPromotionProviderMutationError(original), (error: unknown) => error === original);
    const rateLimit = new MlRateLimitError("promotion_details");
    assert.throws(() => service.throwPromotionProviderMutationError(rateLimit), (error: unknown) => error === rateLimit);

    const summary = { id: "LGH-1", type: "LIGHTNING", status: "started" };
    const supplied = await service.resolvePromotionDetails({}, "a", "seller", "LGH-1", "LIGHTNING", summary);
    assert.equal(supplied, summary);

    const listedIntegration = {
      listUserPromotions: async () => ({ results: [summary] }),
      getPromotionDetails: async () => { throw new Error("não deveria consultar"); },
    };
    assert.equal(
      await service.resolvePromotionDetails(listedIntegration, "a", "seller", "LGH-1"),
      summary,
    );

    const direct = { id: "regular", type: "DEAL", status: "started" };
    assert.equal(await service.resolvePromotionDetails({
      getPromotionDetails: async () => direct,
    }, "a", "seller", "regular", "DEAL"), direct);

    const invalidType = axiosLike(400, { message: "Invalid promotion type" });
    assert.equal(await service.resolvePromotionDetails({
      getPromotionDetails: async () => { throw invalidType; },
      listUserPromotions: async () => ({ results: [direct] }),
    }, "a", "seller", "regular", "UNKNOWN"), direct);
    await assert.rejects(service.resolvePromotionDetails({
      getPromotionDetails: async () => { throw invalidType; },
      listUserPromotions: async () => ({ results: [] }),
    }, "a", "seller", "missing", "UNKNOWN"), (error: unknown) => error === invalidType);
    assert.equal(await service.resolvePromotionDetails({
      getPromotionDetails: async () => { throw invalidType; },
      listUserPromotions: async () => ({ results: [direct] }),
    }, "a", "seller", "regular"), direct);
  });

  it("pagina e deduplica participações sem misturar períodos ou ofertas", async () => {
    const service = serviceWith();
    let activePages = 0;
    const integration = {
      getPromotionItems: async (_account: string, _promotion: string, _type: string, options: any) => {
        if (options.statusItem === "active") {
          activePages += 1;
          return activePages === 1
            ? {
                results: [{ id: "MLB1", status: "active", offer_id: "offer-1", price: 80 }],
                paging: { searchAfter: "next" },
              }
            : { results: null, paging: {} };
        }
        if (options.statusItem === "paused") {
          return {
            results: [
              { id: "MLB1", status: "paused", offer_id: "offer-2" },
              { id: "MLB2", status: "candidate" },
            ],
          };
        }
        return {
          results: [
            { id: "MLB1", status: "active", offer_id: "offer-1", title: "base" },
            { id: "OLD", status: "finished", finish_date: "2026-07-31" },
          ],
        };
      },
    };

    const rows = await service.fetchAllPromotionItems(integration, "account", {
      id: "promotion",
      type: "SMART",
      status: "active",
      start_date: "2026-08-01",
      finish_date: "2026-08-31",
    });
    assert.deepEqual(rows.map((row: any) => row.id).sort(), ["MLB1", "MLB2"]);
    assert.equal(rows.find((row: any) => row.id === "MLB1").price, 80);
    assert.equal(activePages, 2);
  });
});

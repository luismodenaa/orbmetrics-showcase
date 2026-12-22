import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PromotionsService } from "@orbmetrics/core/promotions/promotions.service";

function createService(options: {
  integration?: Record<string, (...args: any[]) => unknown>;
  account?: Record<string, unknown> | null;
  repository?: Record<string, (...args: any[]) => unknown>;
  items?: Record<string, (...args: any[]) => unknown>;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const integration = new Proxy(options.integration ?? {}, {
    get: (source, method: string) => method === "then" ? undefined : (...args: unknown[]) => {
      calls.push({ target: "integration", method, args });
      if (method in source) return Promise.resolve(source[method](...args));
      if (method === "getPromotionCandidate") return Promise.resolve({ id: "candidate-1" });
      if (method === "getPromotionOffer") return Promise.resolve({ item_id: "MLB1", promotion_id: "promo-1", type: "DOD" });
      if (method === "createSellerCampaign" || method === "updateSellerCampaign") return Promise.resolve({ id: "promo-1", type: "SELLER_CAMPAIGN" });
      if (method === "getListingPriceState") return Promise.resolve({ price: 100, hasPriceAutomation: false, hasVariations: false });
      if (method === "updateItemListingPrice") return Promise.resolve({ price: 90 });
      if (method === "addItemToPromotion" || method === "updateItemInPromotion") return Promise.resolve({ price: 80, original_price: 100 });
      return Promise.resolve(undefined);
    },
  });
  const wrap = (target: string, source: Record<string, (...args: any[]) => unknown>, defaults: Record<string, unknown>) =>
    new Proxy(source, {
      get: (value, method: string) => (...args: unknown[]) => {
        calls.push({ target, method, args });
        return Promise.resolve(method in value ? value[method](...args) : defaults[method]);
      },
    });
  const account = options.account === undefined
    ? { id: "account-1", userId: "user-1", marketplace: "MERCADO_LIVRE", externalId: "seller-1", taxRatePercent: 0 }
    : options.account;
  const accounts = wrap("accounts", { findById: async () => account }, {});
  const items = wrap("items", options.items ?? {}, { findByExternalIdsForAccount: [{ externalId: "MLB1", price: 100 }] });
  const repository = wrap("repository", options.repository ?? {}, { findByAccounts: [], findByMlIdWithItems: null });
  const service = new PromotionsService(
    { resolve: () => integration } as never,
    accounts as never,
    items as never,
    {} as never,
    {} as never,
    repository as never,
    {} as never,
    {} as never,
  );
  (service as any).syncSinglePromotion = async () => null;
  return { calls, integration, service };
}

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

describe("PromotionsService | mutações e contratos públicos", () => {
  it("resolve candidato e oferta pela conta", async () => {
    const { service, calls } = createService();
    assert.equal((await service.getCandidate("account-1", "candidate-1") as any).id, "candidate-1");
    assert.deepEqual(await service.getOffer("account-1", "offer-1"), {
      item_id: "MLB1", promotion_id: "promo-1", type: "DOD",
    });
    assert.equal(calls.filter((call) => call.target === "accounts").length, 2);
  });

  it("recusa conta ausente antes de resolver integração", async () => {
    const { service } = createService({ account: null });
    await assert.rejects(service.getCandidate("missing", "candidate-1"), /não encontrada/);
  });

  it("lista promoções por uma ou várias contas", async () => {
    const { service, calls } = createService({ repository: { findByAccounts: async () => [] } });
    assert.deepEqual(await service.listPromotions("account-1"), {
      results: [], paging: { offset: 0, limit: 0, total: 0 },
    });
    await service.listPromotionsForAccounts(["account-1", "account-2"]);
    assert.deepEqual(calls.filter((call) => call.method === "findByAccounts").map((call) => call.args[0]), [
      ["account-1"], ["account-1", "account-2"],
    ]);
  });

  it("retorna placeholder quando a promoção ainda não existe localmente", async () => {
    const { service } = createService({ account: { marketplace: "MERCADO_LIVRE", taxRatePercent: 5 } });
    const result = await service.getPromotionWithItems("account-1", "promo-missing");
    assert.equal(result.promotion.name, "Promoção não encontrada");
    assert.equal(result.promotion.marketplace, "MERCADO_LIVRE");
    assert.equal(result.totalItems, 0);
    assert.equal(result.projectedProfit, null);
  });

  it("cria, atualiza e remove campanha no provider e banco", async () => {
    const { service, calls } = createService();
    assert.equal((await service.createCampaign("account-1", { name: "A", startDate: "2026-08-01", finishDate: "2026-08-31" })).id, "promo-1");
    assert.equal((await service.createCampaignOnMarketplace("account-1", { name: "B", startDate: "2026-09-01", finishDate: "2026-09-30" })).type, "SELLER_CAMPAIGN");
    assert.equal((await service.updateCampaign("account-1", "promo-1", { name: "Nova" })).id, "promo-1");
    await service.deleteCampaign("account-1", "promo-1");
    const update = calls.find((call) => call.method === "updateSellerCampaign")!;
    assert.deepEqual(update.args[2], { name: "Nova" });
    assert.equal(calls.some((call) => call.method === "deleteSellerCampaign"), true);
    assert.equal(calls.some((call) => call.method === "deleteByMlId"), true);
  });

  it("sincroniza preço local somente quando o provider retorna preço válido", async () => {
    const { service, calls } = createService();
    assert.equal((await service.getListingPriceState("account-1", "MLB1")).price, 100);
    assert.deepEqual(await service.updateItemListingPrice("account-1", "MLB1", 90), { price: 90 });
    assert.deepEqual(calls.filter((call) => call.target === "items" && call.method === "updatePriceByExternalIdForAccount").map((call) => call.args[2]), [100, 90]);

    const invalid = createService({ integration: { getListingPriceState: async () => ({ price: 0, hasPriceAutomation: false, hasVariations: false }) } });
    await invalid.service.getListingPriceState("account-1", "MLB1");
    assert.equal(invalid.calls.some((call) => call.method === "updatePriceByExternalIdForAccount"), false);
  });

  it("monta payloads de add, update e remove sem perder campos opcionais", async () => {
    const { service, calls } = createService();
    assert.equal((await service.addItem("account-1", "MLB1", {
      promotionId: "promo-1", promotionType: " seller_campaign ", dealPrice: 80, topDealPrice: 70, stock: 3,
    })).price, 80);
    await service.updateItem("account-1", "MLB1", {
      promotionId: "promo-1", promotionType: "DOD", dealPrice: 75, offerId: "offer-1", removeLoyalty: true,
    });
    await service.removeItem("account-1", "MLB1", "promo-1", "LIGHTNING", "offer-1");
    const add = calls.find((call) => call.method === "addItemToPromotion")!;
    assert.deepEqual(add.args[2], {
      promotion_id: "promo-1", promotion_type: "SELLER_CAMPAIGN", deal_price: 80, top_deal_price: 70, stock: 3,
    });
    const update = calls.find((call) => call.method === "updateItemInPromotion")!;
    assert.equal((update.args[2] as any).remove_loyalty, true);
    const remove = calls.find((call) => call.method === "removeItemFromPromotion")!;
    assert.deepEqual(remove.args[2], { promotionId: "promo-1", promotionType: "LIGHTNING", offerId: "offer-1" });
  });

  it("valida desconto mínimo e campos obrigatórios por tipo", async () => {
    const { service } = createService();
    await assert.rejects(service.addItem("account-1", "MLB1", {
      promotionId: "promo-1", promotionType: "SELLER_CAMPAIGN", dealPrice: 96,
    }), (error) => statusOf(error) === 400);
    await assert.rejects(service.addItem("account-1", "MLB1", {
      promotionId: "promo-1", promotionType: "SMART", dealPrice: 80,
    }), (error) => statusOf(error) === 400);
    await assert.rejects(service.updateItem("account-1", "MLB1", {
      promotionId: "promo-1", promotionType: "SELLER_COUPON_CAMPAIGN", dealPrice: 80,
    }), (error) => statusOf(error) === 400);
  });

  it("reaplica item removendo, adicionando e sincronizando", async () => {
    const { service, calls } = createService({
      repository: {
        findByMlIdWithItems: async () => ({
          items: [{ mlItemId: "MLB1", offerId: "offer-old", dealPrice: 80, topDealPrice: 70 }],
        }),
      },
    });
    const result = await service.reapplyItem("account-1", "MLB1", {
      promotionId: "promo-1", promotionType: "DOD", dealPrice: 75, offerId: "offer-new",
    });
    assert.equal(result.price, 80);
    assert.equal(calls.some((call) => call.method === "removeItemFromPromotion"), true);
    assert.equal(calls.some((call) => call.method === "addItemToPromotion"), true);
  });

  it("duplica campanha e continua quando um item falha", async () => {
    let itemCall = 0;
    const { service, calls } = createService({
      integration: {
        addItemToPromotion: async () => {
          itemCall += 1;
          if (itemCall === 1) throw new Error("provider rejected item");
          return { price: 70, original_price: 100 };
        },
      },
    });
    const campaign = await service.duplicateCampaign("account-1", {
      name: "Cópia", startDate: "2026-09-01", finishDate: "2026-09-30",
      items: [{ mlItemId: "MLB1", dealPrice: 80 }, { mlItemId: "MLB2", dealPrice: 70, topDealPrice: 60 }],
    });
    assert.equal(campaign.id, "promo-1");
    assert.equal(calls.filter((call) => call.method === "addItemToPromotion").length, 2);
  });
});

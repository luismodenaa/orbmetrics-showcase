import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace, MarketplaceAccountActionRequiredReason } from "@prisma/client";
import { MarketplaceAccountActionService } from "@orbmetrics/core/marketplace-accounts/marketplace-account-action.service";
import { MarketplaceAccountScopeService } from "@orbmetrics/core/marketplace-accounts/marketplace-account-scope.service";
import { MarketplaceAccountActionRequiredError } from "@orbmetrics/core/integrations/base/marketplace-account-action-required.error";

const now = new Date("2026-08-21T12:00:00.000Z");
function account(overrides: Record<string, unknown> = {}) {
  return { id: "account", userId: "user", companyId: "company", marketplace: Marketplace.SHOPEE, externalId: "shop", sellerName: "Loja", isActive: true, syncStatus: "completed", lastSyncAt: now, actionRequiredAt: null, actionRequiredReason: MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED, actionRequiredPreviousSyncStatus: null, ...overrides } as any;
}
function statusOf(error: unknown) { return (error as any).getStatus?.(); }

describe("MarketplaceAccountActionService", () => {
  function state(current: any = account()) {
    const calls: any[] = []; let notification: any = { id: "n" }; let user: any = { id: "user", name: "User", email: "u@example.com", emailVerifiedAt: now };
    const repository = {
      findById: async () => current,
      markActionRequired: async (input: any) => { calls.push(["mark", input]); return { ...current, actionRequiredOccurrence: 2 }; },
      clearActionRequired: async (input: any) => { calls.push(["clear", input]); return { ...current, actionRequiredReason: null }; },
    };
    const notificationService = {
      createOnce: async (...args: any[]) => { calls.push(["notify", ...args]); return notification; },
      sendEmail: async (...args: any[]) => calls.push(["email", ...args]),
    };
    const integration = { getValidToken: async () => "token", searchItemsPage: async () => ({ itemIds: [], total: 0, limit: 50 }) };
    const service = new MarketplaceAccountActionService(repository as never, { resolve: () => integration } as never, notificationService as never, { findById: async () => user } as never);
    return { service, calls, integration, setAccount: (value: any) => { current = value; }, setNotification: (value: any) => { notification = value; }, setUser: (value: any) => { user = value; } };
  }

  it("ignora conta ausente e envia notificação/e-mail apenas uma vez", async () => {
    const absent = state(null); await absent.service.requireAction("missing", MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED); assert.equal(absent.calls.length, 0);
    const current = state(account({ actionRequiredAt: now, actionRequiredPreviousSyncStatus: "pending" }));
    current.setNotification(null); await current.service.requireAction("account", MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED); assert.equal(current.calls.some((call) => call[0] === "email"), false);
    current.setNotification({ id: "n" }); current.setUser(null); await current.service.requireAction("account", MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED);
    current.setUser({ email: "u@example.com", emailVerifiedAt: null }); await current.service.requireAction("account", MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED);
    current.setUser({ name: "User", email: "u@example.com", emailVerifiedAt: now }); await current.service.requireAction("account", MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED);
    assert.equal(current.calls.some((call) => call[0] === "email"), true);
  });

  it("preserva pausa quando notificação falha com Error ou valor primitivo", async () => {
    for (const failure of [new Error("mail"), "offline"]) {
      const current = account();
      const service = new MarketplaceAccountActionService({ findById: async () => current, markActionRequired: async () => ({ ...current, actionRequiredOccurrence: 1 }) } as never, {} as never, { createOnce: async () => { throw failure; } } as never, {} as never);
      await service.requireAction("account", MarketplaceAccountActionActionReason());
    }
  });

  it("valida ownership, conexão e ausência de pendência", async () => {
    const stateful = state(null);
    await assert.rejects(stateful.service.validateAndRelease("user", "account"), (error) => statusOf(error) === 404);
    stateful.setAccount(account({ userId: "other" })); await assert.rejects(stateful.service.validateAndRelease("user", "account"), (error) => statusOf(error) === 404);
    stateful.setAccount(account({ isActive: false })); await assert.rejects(stateful.service.validateAndRelease("user", "account"), (error) => statusOf(error) === 409);
    const clean = account({ actionRequiredReason: null }); stateful.setAccount(clean); assert.equal(await stateful.service.validateAndRelease("user", "account"), clean);
  });

  it("restaura status anterior ou fallback após validação do provider", async () => {
    for (const [previous, lastSyncAt, expected] of [["syncing", now, "pending"], ["action_required", now, "pending"], ["failed", now, "failed"], [null, now, "completed"], [null, null, "pending"]] as const) {
      const current = state(account({ actionRequiredPreviousSyncStatus: previous, lastSyncAt }));
      await current.service.validateAndRelease("user", "account");
      assert.equal(current.calls.find((call) => call[0] === "clear")?.[1].restoredSyncStatus, expected);
    }
  });

  it("distingue ação ainda necessária de indisponibilidade transitória", async () => {
    const actionRequired = state(); actionRequired.integration.searchItemsPage = async () => { throw new MarketplaceAccountActionRequiredError(MarketplaceAccountActionActionReason(), "error_kyc_auth", "seller registration"); };
    await assert.rejects(actionRequired.service.validateAndRelease("user", "account"), (error) => statusOf(error) === 409);
    const unavailable = state(); unavailable.integration.searchItemsPage = async () => { throw new Error("network"); };
    await assert.rejects(unavailable.service.validateAndRelease("user", "account"), (error) => statusOf(error) === 503);
  });
});

function MarketplaceAccountActionActionReason() {
  return MarketplaceAccountActionRequiredReason.SHOPEE_SELLER_REGISTRATION_REQUIRED;
}

describe("MarketplaceAccountScopeService", () => {
  function state() {
    let current: any = account(); let company: any = { id: "company" }; let rows: any[] = [account(), account({ id: "inactive", isActive: false })];
    const service = new MarketplaceAccountScopeService({ findById: async () => current, findAllByScope: async () => rows } as never, { findByIdForUser: async () => company } as never);
    return { service, setAccount: (v: any) => { current = v; }, setCompany: (v: any) => { company = v; }, setRows: (v: any[]) => { rows = v; } };
  }

  it("valida empresa e conta explícita em todas as dimensões", async () => {
    const current = state(); current.setCompany(null);
    await assert.rejects(current.service.resolve("user", { companyId: "company" }), (error) => statusOf(error) === 400);
    current.setCompany({ id: "company" }); current.setAccount(null);
    await assert.rejects(current.service.resolve("user", { marketplaceAccountId: "account" }), (error) => statusOf(error) === 400);
    current.setAccount(account({ userId: "other" })); await assert.rejects(current.service.resolve("user", { marketplaceAccountId: "account" }), (error) => statusOf(error) === 400);
    current.setAccount(account({ isActive: false })); await assert.rejects(current.service.resolve("user", { marketplaceAccountId: "account" }), (error) => statusOf(error) === 400);
    current.setAccount(account()); await assert.rejects(current.service.resolve("user", { marketplaceAccountId: "account", marketplace: Marketplace.MERCADO_LIVRE }), (error) => statusOf(error) === 400);
    current.setAccount(account({ companyId: "other" })); await assert.rejects(current.service.resolve("user", { marketplaceAccountId: "account", companyId: "company" }), (error) => statusOf(error) === 400);
  });

  it("resolve conta explícita ou todas as ativas no escopo", async () => {
    const current = state();
    assert.deepEqual(await current.service.resolve("user", { marketplaceAccountId: "account", companyId: "company", marketplace: Marketplace.SHOPEE }), ["account"]);
    assert.deepEqual(await current.service.resolve("user"), ["account"]);
    current.setRows([]);
    assert.deepEqual(await current.service.resolveWithAccounts("user", { marketplace: Marketplace.SHOPEE }), { accountIds: [], accounts: [] });
  });
});

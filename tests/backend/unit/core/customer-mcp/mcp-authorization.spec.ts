import * as assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { BillingPlan, SubscriptionStatus, SystemRole } from "@prisma/client";
import { generateMcpToken } from "@orbmetrics/core/customer-mcp/helpers/mcp-token";
import { McpAuthorizationError } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-authorization.service";
import type { NewMcpConnection } from "@orbmetrics/core/customer-mcp/interfaces/mcp-access.types";
import { McpAuthorizationService } from "@orbmetrics/core/customer-mcp/services/mcp-authorization.service";
import {
  account,
  FakeAccessRepository,
  FakeConnectionRepository,
  FUTURE,
  NOW,
  ownerIdentity,
  proSubscription,
} from "./fakes";

async function setup(options: { userId?: string; accountIds?: string[] } = {}) {
  const connections = new FakeConnectionRepository();
  const access = new FakeAccessRepository();
  access.subscriptions.set("owner-1", proSubscription());
  access.identities.set("owner-1", ownerIdentity("owner-1"));
  access.accounts.set("owner-1", [account("acc-1"), account("acc-2"), account("acc-3")]);
  const generated = generateMcpToken();
  const data: NewMcpConnection = {
    ownerId: "owner-1",
    userId: options.userId ?? "owner-1",
    name: "Cliente",
    publicId: generated.publicId,
    tokenHash: generated.tokenHash,
    expiresAt: FUTURE,
    accountIds: options.accountIds ?? ["acc-1", "acc-2"],
  };
  const record = await connections.create(data);
  const service = new McpAuthorizationService(connections, access);
  return { connections, access, service, token: generated.token, record };
}

async function codeOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    assert.ok(error instanceof McpAuthorizationError);
    return error.code;
  }
}

function memberSetup(permissions: Record<string, unknown> | null, overrides = {}) {
  return {
    ownerId: "owner-1",
    isActive: true,
    deletedAt: null,
    permissions: permissions as never,
    ...overrides,
  };
}

describe("McpAuthorizationService", () => {
  it("authorizes an owner and limits accounts to the connection snapshot", async () => {
    const { service, token } = await setup();
    const context = await service.authorize(token, { screens: ["financial.dre"] }, NOW);
    assert.equal(context.isOwner, true);
    assert.equal(context.permissions, null);
    assert.deepEqual(context.accountIds, ["acc-1", "acc-2"]);
    assert.deepEqual(context.entitlement, { plan: "PRO", source: "PAID" });
    assert.equal(context.timezone, "America/Sao_Paulo");
  });

  it("does not add accounts connected after the connection was created", async () => {
    const { service, token, access } = await setup();
    access.accounts.get("owner-1")!.push(account("acc-new"));
    const context = await service.authorize(token, { screens: [] }, NOW);
    assert.deepEqual(context.accountIds, ["acc-1", "acc-2"]);
  });

  it("drops accounts that became inactive and refuses them when requested", async () => {
    const { service, token, access } = await setup();
    access.accounts.set("owner-1", [account("acc-1"), account("acc-2", { isActive: false })]);
    const context = await service.authorize(token, { screens: [] }, NOW);
    assert.deepEqual(context.accountIds, ["acc-1"]);
    assert.equal(await codeOf(service.authorize(token, { screens: [], requestedAccountIds: ["acc-2"] }, NOW)), "FORBIDDEN");
  });

  it("answers FORBIDDEN identically for foreign, unauthorized and nonexistent account ids", async () => {
    const { service, token, access } = await setup();
    access.accounts.set("other-owner", [account("foreign-1")]);
    for (const id of ["foreign-1", "acc-3", "does-not-exist"]) {
      assert.equal(
        await codeOf(service.authorize(token, { screens: [], requestedAccountIds: [id] }, NOW)),
        "FORBIDDEN",
      );
    }
    const ok = await service.authorize(token, { screens: [], requestedAccountIds: ["acc-1"] }, NOW);
    assert.deepEqual(ok.accountIds, ["acc-1", "acc-2"]);
    assert.deepEqual(ok.effectiveAccountIds, ["acc-1"]);
  });

  it("rejects malformed, unknown, JWT-like, revoked and expired credentials as UNAUTHENTICATED", async () => {
    const { service, token, connections, record } = await setup();
    for (const value of [undefined, "", "eyJhbGciOiJIUzI1NiJ9.e30.sig", generateMcpToken().token]) {
      assert.equal(await codeOf(service.authorize(value, { screens: [] }, NOW)), "UNAUTHENTICATED");
    }
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, FUTURE)), "UNAUTHENTICATED");
    await connections.revoke(record.id, "owner-1", "owner-1", NOW);
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "UNAUTHENTICATED");
  });

  it("applies revocation and plan changes between consecutive calls", async () => {
    const { service, token, access } = await setup();
    assert.ok(await service.authorize(token, { screens: [] }, NOW));
    access.subscriptions.set("owner-1", proSubscription({ plan: BillingPlan.START }));
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "PLAN_REQUIRED");
    access.subscriptions.set("owner-1", proSubscription({ status: SubscriptionStatus.EXPIRED }));
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "PLAN_REQUIRED");
    access.subscriptions.set("owner-1", proSubscription());
    assert.ok(await service.authorize(token, { screens: [] }, NOW));
  });

  it("denies beta-like START users without an entitlement and accepts a valid trial", async () => {
    const { service, token, access } = await setup();
    access.subscriptions.set(
      "owner-1",
      proSubscription({ plan: BillingPlan.START, status: SubscriptionStatus.TRIALING, trialEndsAt: NOW }),
    );
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "PLAN_REQUIRED");
    access.subscriptions.set(
      "owner-1",
      proSubscription({ plan: BillingPlan.START, status: SubscriptionStatus.TRIALING, trialEndsAt: FUTURE }),
    );
    const context = await service.authorize(token, { screens: [] }, NOW);
    assert.deepEqual(context.entitlement, { plan: "PRO", source: "TRIAL" });
  });

  it("denies system admins and missing identities", async () => {
    const { service, token, access } = await setup();
    access.identities.set("owner-1", ownerIdentity("owner-1", { systemRole: SystemRole.ADMIN }));
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "FORBIDDEN");
    access.identities.delete("owner-1");
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "FORBIDDEN");
  });

  it("denies an owner connection whose user later became a member", async () => {
    const { service, token, access } = await setup();
    access.identities.set("owner-1", ownerIdentity("owner-1", { membership: memberSetup({}) }));
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "FORBIDDEN");
  });

  it("evaluates member permissions per call with independent screens", async () => {
    const { service, token, access } = await setup({ userId: "member-1" });
    const permissions = {
      "ads.campaigns": { access: "read" },
      "financial.entries": { access: "read" },
    };
    access.identities.set("member-1", ownerIdentity("member-1", { membership: memberSetup(permissions) }));
    const allowed = await service.authorize(token, { screens: ["ads.campaigns"] }, NOW);
    assert.equal(allowed.isOwner, false);
    assert.deepEqual(allowed.permissions, permissions);
    assert.equal(await codeOf(service.authorize(token, { screens: ["financial.dre"] }, NOW)), "FORBIDDEN");
    assert.equal(
      await codeOf(service.authorize(token, { screens: ["financial.entries", "financial.dre"] }, NOW)),
      "FORBIDDEN",
    );
    access.identities.set(
      "member-1",
      ownerIdentity("member-1", { membership: memberSetup({ "ads.campaigns": { access: "none" } }) }),
    );
    assert.equal(await codeOf(service.authorize(token, { screens: ["ads.campaigns"] }, NOW)), "FORBIDDEN");
  });

  it("rejects inactive, removed, other-owner and role-less members immediately", async () => {
    const { service, token, access } = await setup({ userId: "member-1" });
    const permissions = { "ads.campaigns": { access: "read" } };
    const variants = [
      memberSetup(permissions, { isActive: false }),
      memberSetup(permissions, { deletedAt: NOW }),
      memberSetup(permissions, { ownerId: "owner-2" }),
    ];
    for (const membership of variants) {
      access.identities.set("member-1", ownerIdentity("member-1", { membership }));
      assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "FORBIDDEN");
    }
    access.identities.set("member-1", ownerIdentity("member-1", { membership: null }));
    assert.equal(await codeOf(service.authorize(token, { screens: [] }, NOW)), "FORBIDDEN");
    access.identities.set("member-1", ownerIdentity("member-1", { membership: memberSetup(null) }));
    assert.equal(await codeOf(service.authorize(token, { screens: ["ads.campaigns"] }, NOW)), "FORBIDDEN");
  });

  it("authorize and authenticate are reads: they never advance lastUsedAt (previously every authorize touched it)", async () => {
    const { service, token, connections } = await setup();
    await service.authorize(token, { screens: [] }, NOW);
    await service.authenticate(token, NOW);
    assert.equal(connections.touches.length, 0);
  });

  it("authenticate returns only verified subject ids and applies the same live checks", async () => {
    const { service, token, connections, access } = await setup();
    const subject = await service.authenticate(token, NOW);
    assert.deepEqual(subject, { connectionId: "conn-1", ownerId: "owner-1", userId: "owner-1" });
    assert.ok(!JSON.stringify(subject).includes(token));
    access.subscriptions.set("owner-1", proSubscription({ plan: BillingPlan.START }));
    assert.equal(await codeOf(service.authenticate(token, NOW)), "PLAN_REQUIRED");
    access.subscriptions.set("owner-1", proSubscription());
    assert.equal(await codeOf(service.authenticate("nope", NOW)), "UNAUTHENTICATED");
    await connections.revoke("conn-1", "owner-1", "owner-1", NOW);
    assert.equal(await codeOf(service.authenticate(token, NOW)), "UNAUTHENTICATED");
  });

  it("recordUse advances lastUsedAt at the throttled interval and never fails the caller", async () => {
    const { service, connections } = await setup();
    await service.recordUse("conn-1", NOW);
    assert.equal(connections.touches.length, 1);
    assert.equal(connections.touches[0].id, "conn-1");
    assert.equal(connections.touches[0].olderThan.getTime(), NOW.getTime() - 5 * 60_000);
    connections.failTouch = true;
    await service.recordUse("conn-1", NOW);
  });

  it("computes effectiveAccountIds once: the requested subset or the live scope, keeping the full scope separate", async () => {
    const { service, token } = await setup();
    const subset = await service.authorize(token, { screens: [], requestedAccountIds: ["acc-2", "acc-2"] }, NOW);
    assert.deepEqual(subset.effectiveAccountIds, ["acc-2"]);
    assert.deepEqual(subset.accountIds, ["acc-1", "acc-2"]);
    const whole = await service.authorize(token, { screens: [] }, NOW);
    assert.deepEqual(whole.effectiveAccountIds, ["acc-1", "acc-2"]);
    assert.equal(whole.coversAllOwnerAccounts, false, "2 of 3 owner accounts: subset semantics are preserved");
    assert.equal(subset.coversAllOwnerAccounts, false);
    const outside = service.authorize(token, { screens: [], requestedAccountIds: ["acc-3"] }, NOW);
    assert.equal(await codeOf(outside), "FORBIDDEN");
  });
});

describe("McpAuthorizationService uses the real clock when no instant is given", () => {
  it("authorize, authenticate and recordUse judge expiry and stamp use at the current instant", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW.getTime() });
    try {
      const { service, token, connections, record } = await setup();
      assert.ok(await service.authorize(token, { screens: [] }));
      assert.deepEqual(await service.authenticate(token), { connectionId: record.id, ownerId: "owner-1", userId: "owner-1" });
      await service.recordUse(record.id);
      assert.equal(connections.touches[0].now.getTime(), NOW.getTime());
      mock.timers.reset();
      mock.timers.enable({ apis: ["Date"], now: FUTURE.getTime() + 1000 });
      assert.equal(await codeOf(service.authorize(token, { screens: [] })), "UNAUTHENTICATED", "an expired credential is refused by the default clock");
      assert.equal(await codeOf(service.authenticate(token)), "UNAUTHENTICATED");
    } finally {
      mock.timers.reset();
    }
  });
});

import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BillingPlan, SubscriptionStatus } from "@prisma/client";
import { MCP_TOOL_CATALOG } from "@orbmetrics/core/customer-mcp/helpers/mcp-tool-catalog";
import type { McpManagementPrincipal } from "@orbmetrics/core/customer-mcp/interfaces/mcp-access.types";
import { McpConnectionContentionError } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-connection.repository";
import { McpConnectionService } from "@orbmetrics/core/customer-mcp/services/mcp-connection.service";
import { account, FakeAccessRepository, FakeConnectionRepository, FUTURE, NOW, proSubscription } from "./fakes";
import { BillingPlan as Plan } from "@prisma/client";

const owner: McpManagementPrincipal = {
  userId: "owner-1",
  ownerId: "owner-1",
  isMember: false,
  permissions: null,
  ownerName: null,
};

const member: McpManagementPrincipal = {
  userId: "member-1",
  ownerId: "owner-1",
  isMember: true,
  permissions: { "ads.overview": { access: "read" } },
  ownerName: "Dona",
};

function input(overrides = {}) {
  return { name: " Claude Code ", expiresInDays: 30, accountIds: ["acc-1"], consent: true, ...overrides };
}

async function rejects(promise: Promise<unknown>, code: string, status?: number) {
  await assert.rejects(promise, (error: { getResponse?: () => { code?: string }; getStatus?: () => number }) => {
    assert.equal(error.getResponse?.().code, code);
    if (status) {
      assert.equal(error.getStatus?.(), status);
    }
    return true;
  });
}

describe("McpConnectionService", () => {
  let connections: FakeConnectionRepository;
  let access: FakeAccessRepository;
  let service: McpConnectionService;
  const previousUrl = process.env.CUSTOMER_MCP_PUBLIC_URL;

  beforeEach(() => {
    connections = new FakeConnectionRepository();
    access = new FakeAccessRepository();
    access.subscriptions.set("owner-1", proSubscription());
    access.accounts.set("owner-1", [account("acc-1"), account("acc-2"), account("acc-off", { isActive: false })]);
    service = new McpConnectionService(connections, access);
  });

  afterEach(() => {
    if (previousUrl === undefined) delete process.env.CUSTOMER_MCP_PUBLIC_URL;
    else process.env.CUSTOMER_MCP_PUBLIC_URL = previousUrl;
  });

  it("describes eligibility, tools, accounts and the freshness copy", async () => {
    process.env.CUSTOMER_MCP_PUBLIC_URL = " https://mcp.example.test/mcp ";
    const overview = await service.overview(owner, NOW);
    assert.equal(overview.eligible, true);
    assert.equal(overview.ineligibleReason, null);
    assert.deepEqual(overview.entitlement, { plan: "PRO", source: "PAID", endsAt: FUTURE.toISOString() });
    assert.equal(overview.endpointUrl, "https://mcp.example.test/mcp");
    assert.equal(overview.tools.length, 10);
    assert.deepEqual(overview.accounts.map((item) => item.id), ["acc-1", "acc-2"]);
    assert.equal(overview.canRevokeTeamConnections, true);
    assert.match(overview.copy.freshness, /não representa necessariamente o estado do marketplace em tempo real/);
    assert.deepEqual(overview.tools.map((tool) => tool.name), MCP_TOOL_CATALOG.map((tool) => tool.name));
  });

  it("reports ineligible plans without failing and flags per-tool permissions for members", async () => {
    delete process.env.CUSTOMER_MCP_PUBLIC_URL;
    access.subscriptions.set("owner-1", proSubscription({ plan: BillingPlan.START }));
    const overview = await service.overview(member, NOW);
    assert.equal(overview.eligible, false);
    assert.equal(overview.ineligibleReason, "PLAN_REQUIRED");
    assert.equal(overview.entitlement, null);
    assert.equal(overview.endpointUrl, null);
    assert.equal(overview.canRevokeTeamConnections, false);
    const allowed = overview.tools.filter((tool) => tool.allowed).map((tool) => tool.name);
    assert.deepEqual(allowed, ["list_accounts", "get_ads_overview"]);
  });

  it("creates a hash-only connection with an explicit account snapshot and returns the token once", async () => {
    const result = await service.create(owner, input(), NOW);
    assert.match(result.token, /^omcp_[A-Za-z0-9_-]{12}\.[A-Za-z0-9_-]{43}$/);
    assert.equal(result.connection.name, "Claude Code");
    assert.equal(result.connection.status, "ACTIVE");
    assert.equal(result.connection.expiresAt, new Date(NOW.getTime() + 30 * 86_400_000).toISOString());
    assert.deepEqual(result.connection.accounts.map((item) => item.id), ["acc-1"]);
    assert.equal(result.connection.owner, null);
    assert.equal(JSON.stringify(result.connection).includes(result.token), false);
    assert.equal(result.connection.tokenHint.includes(result.token.split(".")[1]), false);
    assert.equal(JSON.stringify(connections.records).includes(result.token), false);
  });

  it("requires consent, a valid plan, readable tools and valid arguments", async () => {
    await rejects(service.create(owner, input({ consent: false }), NOW), "MCP_CONSENT_REQUIRED", 400);
    access.subscriptions.set("owner-1", proSubscription({ plan: BillingPlan.START }));
    await rejects(service.create(owner, input(), NOW), "MCP_PLAN_REQUIRED", 403);
    access.subscriptions.set("owner-1", proSubscription());
    await rejects(service.create({ ...member, permissions: null }, input(), NOW), "MCP_PERMISSION_REQUIRED", 403);
    for (const accountIds of [[], ["acc-off"], ["acc-9"], ["acc-1", "acc-9"]]) {
      await rejects(service.create(owner, input({ accountIds }), NOW), "MCP_ACCOUNTS_INVALID", 400);
    }
    await rejects(
      service.create(owner, input({ accountIds: Array.from({ length: 21 }, (_, i) => `a${i}`) }), NOW),
      "MCP_ACCOUNTS_INVALID",
      400,
    );
    for (const expiresInDays of [0, 91, 1.5]) {
      await rejects(service.create(owner, input({ expiresInDays }), NOW), "MCP_EXPIRY_INVALID", 400);
    }
    assert.equal(connections.records.length, 0);
  });

  it("deduplicates account ids and enforces the active connection limit per user", async () => {
    const created = await service.create(owner, input({ accountIds: ["acc-1", "acc-1"] }), NOW);
    assert.deepEqual(connections.records[0].accountIds, ["acc-1"]);
    assert.ok(created.token);
    for (let index = 1; index < 10; index += 1) {
      await service.create(owner, input(), NOW);
    }
    await rejects(service.create(owner, input(), NOW), "MCP_CONNECTION_LIMIT", 409);
    await service.revoke(owner, connections.records[0].id, NOW);
    assert.ok(await service.create(owner, input(), NOW));
  });

  it("reports repository contention as a retryable 503 without creating a connection", async () => {
    connections.createError = new McpConnectionContentionError();
    await rejects(service.create(owner, input(), NOW), "MCP_CONNECTION_BUSY", 503);
    assert.equal(connections.records.length, 0);
    connections.createError = new Error("db down");
    await assert.rejects(service.create(owner, input(), NOW), /db down/);
  });

  it("lists own connections for a member and the whole tenant only for the owner", async () => {
    await service.create(owner, input(), NOW);
    await service.create(member, input(), NOW);
    const mine = await service.list(member, "mine", NOW);
    assert.equal(mine.items.length, 1);
    assert.equal(mine.items[0].owner, null);
    await rejects(service.list(member, "team", NOW), "MCP_OWNER_REQUIRED", 403);
    const team = await service.list(owner, "team", NOW);
    assert.equal(team.items.length, 2);
    assert.deepEqual(team.items.map((item) => item.owner?.isOwner), [true, false]);
  });

  it("shows expired and revoked states and keeps listing after a downgrade", async () => {
    await service.create(owner, input({ expiresInDays: 1 }), NOW);
    const second = await service.create(owner, input(), NOW);
    await service.revoke(owner, second.connection.id, NOW);
    access.subscriptions.set("owner-1", proSubscription({ plan: BillingPlan.START, status: SubscriptionStatus.EXPIRED }));
    const later = new Date(NOW.getTime() + 2 * 86_400_000);
    const { items } = await service.list(owner, "mine", later);
    assert.deepEqual(items.map((item) => item.status).sort(), ["EXPIRED", "REVOKED"]);
    assert.ok(items.every((item) => item.accounts.length === 1));
  });

  it("revokes idempotently, scopes members to their own connections and hides foreign tenants", async () => {
    const ownerConnection = await service.create(owner, input(), NOW);
    const memberConnection = await service.create(member, input(), NOW);
    await rejects(service.revoke(member, ownerConnection.connection.id, NOW), "MCP_CONNECTION_NOT_FOUND", 404);
    await rejects(
      service.revoke({ ...owner, ownerId: "owner-2", userId: "owner-2" }, memberConnection.connection.id, NOW),
      "MCP_CONNECTION_NOT_FOUND",
      404,
    );
    await service.revoke(member, memberConnection.connection.id, NOW);
    await service.revoke(member, memberConnection.connection.id, NOW);
    await service.revoke(owner, memberConnection.connection.id, NOW);
    assert.equal(connections.records[1].revokedAt?.getTime(), NOW.getTime());
    await service.revoke(owner, ownerConnection.connection.id, NOW);
    assert.ok(connections.records[0].revokedAt);
  });

  it("omits accounts that no longer exist from connection views", async () => {
    await service.create(owner, input({ accountIds: ["acc-1", "acc-2"] }), NOW);
    access.accounts.set("owner-1", [account("acc-2")]);
    const { items } = await service.list(owner, "mine", NOW);
    assert.deepEqual(items[0].accounts.map((item) => item.id), ["acc-2"]);
  });
});

describe("McpConnectionService uses the real clock when no instant is given", () => {
  let connections: FakeConnectionRepository;
  let access: FakeAccessRepository;
  let service: McpConnectionService;

  beforeEach(() => {
    connections = new FakeConnectionRepository();
    access = new FakeAccessRepository();
    access.subscriptions.set("owner-1", proSubscription());
    access.accounts.set("owner-1", [account("acc-1")]);
    service = new McpConnectionService(connections, access);
    mock.timers.enable({ apis: ["Date"], now: NOW.getTime() });
  });
  afterEach(() => mock.timers.reset());

  it("overview evaluates the entitlement at the current instant, so an expired access is reported as such", async () => {
    assert.deepEqual(await service.overview(owner), await service.overview(owner, NOW));
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: FUTURE.getTime() + 1000 });
    const expired = await service.overview(owner);
    assert.equal(expired.eligible, false, "the default instant is the clock, not a fixed date");
    assert.equal(expired.entitlement, null);
  });

  it("an open-ended manual access reports endsAt null instead of inventing an end date", async () => {
    access.subscriptions.set("owner-1", proSubscription({ plan: Plan.START, accessEndsAt: null, manualAccess: { plan: Plan.SCALE, endsAt: null, revokedAt: null } }));
    const overview = await service.overview(owner, NOW);
    assert.deepEqual(overview.entitlement, { plan: "SCALE", source: "MANUAL", endsAt: null });
  });

  it("create, list and revoke take their dates from the current instant", async () => {
    const created = await service.create(owner, input());
    assert.equal(created.connection.expiresAt, new Date(NOW.getTime() + 30 * 86_400_000).toISOString());
    const listed = await service.list(owner, "mine");
    assert.equal(listed.items[0].status, "ACTIVE");
    await service.revoke(owner, created.connection.id);
    assert.equal(connections.records[0].revokedAt?.getTime(), NOW.getTime());
    assert.equal((await service.list(owner, "mine")).items[0].status, "REVOKED");
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: NOW.getTime() + 31 * 86_400_000 });
    connections.records[0].revokedAt = null;
    assert.equal((await service.list(owner, "mine")).items[0].status, "EXPIRED", "listing judges expiry at the current instant");
  });
});

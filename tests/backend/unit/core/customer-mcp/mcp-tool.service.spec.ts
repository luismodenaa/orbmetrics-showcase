import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRequire } from "node:module";
import { mock } from "node:test";
import { join } from "node:path";
import type { BadRequestException as BadRequestExceptionType } from "@nestjs/common";

// The source under test resolves @nestjs/common from core/; instanceof only holds for that same copy
// (the workspace also has a root copy), so the test builds the exception from core's own resolution.
const { BadRequestException } = createRequire(join(__dirname, "../../../../../core/package.json"))("@nestjs/common") as {
  BadRequestException: new (message: string) => BadRequestExceptionType;
};
import { MCP_FRESHNESS_DISCLAIMER, MCP_TOOL_NAMES, type McpToolName } from "@orbmetrics/core/customer-mcp/helpers/mcp-tool-catalog";
import { generateMcpToken } from "@orbmetrics/core/customer-mcp/helpers/mcp-token";
import { McpAuthorizationError } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-authorization.service";
import type { McpAuditEntry } from "@orbmetrics/core/customer-mcp/interfaces/mcp-access.types";
import { McpReadResult, McpToolError } from "@orbmetrics/core/customer-mcp/interfaces/mcp-tool.types";
import { McpAuditService } from "@orbmetrics/core/customer-mcp/services/mcp-audit.service";
import { McpAuthorizationService } from "@orbmetrics/core/customer-mcp/services/mcp-authorization.service";
import { McpToolService } from "@orbmetrics/core/customer-mcp/services/mcp-tool.service";
import {
  account,
  FakeAccessRepository,
  FakeConnectionRepository,
  FUTURE,
  NOW,
  ownerIdentity,
  proSubscription,
} from "./fakes";

const readResult = (overrides: Partial<McpReadResult> = {}): McpReadResult => ({
  data: { ok: true },
  resultCount: 2,
  accountsQueried: 2,
  coverageStatus: "complete",
  ...overrides,
});

async function setup(options: { userId?: string; failAudit?: boolean } = {}) {
  const connections = new FakeConnectionRepository();
  const access = new FakeAccessRepository();
  access.subscriptions.set("owner-1", proSubscription());
  access.identities.set("owner-1", ownerIdentity("owner-1"));
  access.accounts.set("owner-1", [account("acc-1"), account("acc-2"), account("acc-3")]);
  const generated = generateMcpToken();
  await connections.create({
    ownerId: "owner-1",
    userId: options.userId ?? "owner-1",
    name: "Cliente",
    publicId: generated.publicId,
    tokenHash: generated.tokenHash,
    expiresAt: FUTURE,
    accountIds: ["acc-1", "acc-2"],
  });
  const entries: McpAuditEntry[] = [];
  const audit = new McpAuditService({
    record: async (entry) => {
      if (options.failAudit) {
        throw new Error("audit down");
      }
      entries.push(entry);
    },
    findExpiredIds: async () => [],
    deleteExpiredByIds: async () => 0,
  });
  const dispatched: Array<{ service: string; method: string; accountIds?: string[] }> = [];
  let behavior: () => Promise<McpReadResult> = async () => readResult();
  const spy = (service: string, method: string) => async (_context: unknown, _args: unknown, accountIds?: string[]) => {
    dispatched.push({ service, method, accountIds });
    return behavior();
  };
  const sales = { overview: spy("sales", "overview"), trend: spy("sales", "trend"), topProducts: spy("sales", "topProducts") };
  const ads = {
    overview: spy("ads", "overview"),
    campaigns: spy("ads", "campaigns"),
    campaignDetail: spy("ads", "campaignDetail"),
    items: spy("ads", "items"),
  };
  const financial = { dre: spy("financial", "dre"), entries: spy("financial", "entries") };
  const service = new McpToolService(
    new McpAuthorizationService(connections, access),
    sales as never,
    ads as never,
    financial as never,
    audit,
  );
  return { service, entries, dispatched, access, connections, token: generated.token, setBehavior: (next: () => Promise<McpReadResult>) => (behavior = next) };
}

const argsFor: Record<McpToolName, object> = {
  list_accounts: {},
  get_sales_overview: {},
  get_sales_trend: {},
  get_top_products: {},
  get_ads_overview: {},
  list_ad_campaigns: {},
  get_ad_campaign_detail: { marketplaceAccountId: "acc-1", campaignId: "c1" },
  get_ad_items_performance: {},
  get_financial_dre: { month: "2026-10" },
  list_financial_entries: { dateFrom: "2026-10-01", dateTo: "2026-10-31" },
};

describe("McpToolService", () => {
  it("lists exactly the ten allowlisted tools", () => {
    assert.deepEqual([...MCP_TOOL_NAMES], Object.keys(argsFor));
    assert.equal(MCP_TOOL_NAMES.length, 10);
  });

  it("routes every tool to its own read service with the live authorized scope", async () => {
    const { service, dispatched, token } = await setup();
    for (const tool of MCP_TOOL_NAMES) {
      await service.execute(tool, token, argsFor[tool] as never, NOW);
    }
    assert.deepEqual(
      dispatched.map((item) => `${item.service}.${item.method}`),
      [
        "sales.overview", "sales.trend", "sales.topProducts", "ads.overview", "ads.campaigns",
        "ads.campaignDetail", "ads.items", "financial.dre", "financial.entries",
      ],
    );
    assert.deepEqual(dispatched[0].accountIds, ["acc-1", "acc-2"]);
  });

  it("lists only the authorized accounts and proves nothing about report freshness", async () => {
    const { service, token } = await setup();
    const output = await service.execute("list_accounts", token, {}, NOW);
    const accounts = output.data.accounts as Array<Record<string, unknown>>;
    assert.deepEqual(accounts.map((item) => item.id), ["acc-1", "acc-2"]);
    assert.deepEqual(Object.keys(accounts[0]).sort(), ["id", "label", "lastSyncAt", "marketplace", "status"]);
    assert.equal(output.meta.syncedAt, "unknown");
    assert.equal(output.meta.currency, "BRL", "OrbMetrics is Brazil-only: a read that does not state a currency is BRL, never unknown");
    assert.equal(output.resultCount, 2);
  });

  it("returns complete metadata and writes a technical audit record without arguments", async () => {
    const { service, entries, token } = await setup();
    const output = await service.execute("get_sales_overview", token, { period: "7d" } as never, NOW);
    assert.equal(output.meta.disclaimer, MCP_FRESHNESS_DISCLAIMER);
    assert.deepEqual(Object.keys(output.meta).sort(), [
      "completeness", "coverage", "currency", "dataThrough", "disclaimer", "effectivePeriod", "generatedAt", "notes",
      "omittedFields", "requestedPeriod", "syncedAt", "timezone",
    ]);
    assert.equal(output.meta.timezone, "America/Sao_Paulo");
    assert.equal(output.meta.coverage.accountsAuthorized, 2);
    assert.equal(output.meta.dataThrough, null);
    assert.equal(output.meta.generatedAt, NOW.toISOString());
    assert.equal(entries.length, 1);
    assert.deepEqual(Object.keys(entries[0]).sort(), [
      "connectionId", "durationMs", "errorCode", "expiresAt", "outcome", "ownerId", "resultCount", "tool", "userId",
    ]);
    assert.equal(entries[0].outcome, "SUCCESS");
    assert.equal(entries[0].tool, "get_sales_overview");
    assert.equal(entries[0].resultCount, 2);
    assert.equal(JSON.stringify(entries).includes("7d"), false);
  });

  it("passes the read result metadata through to the response", async () => {
    const { service, token, setBehavior } = await setup();
    setBehavior(async () =>
      readResult({
        period: { dateFrom: "2026-11-06", dateTo: "2026-11-06", kind: "civil-day-keys" },
        requestedPeriod: { period: "1d", dateFrom: null, dateTo: null },
        currency: "BRL",
        dataThrough: "2026-11-06",
        syncedAt: "2026-11-07T10:00:00.000Z",
        accountsWithData: 1,
        coverageStatus: "partial",
        omittedFields: ["cmv"],
        notes: ["n"],
      }),
    );
    const { meta } = await service.execute("get_ads_overview", token, { period: "1d" }, NOW);
    assert.equal(meta.currency, "BRL");
    assert.equal(meta.dataThrough, "2026-11-06");
    assert.equal(meta.syncedAt, "2026-11-07T10:00:00.000Z");
    assert.deepEqual(meta.coverage, { accountsAuthorized: 2, accountsQueried: 2, accountsWithData: 1, status: "partial" });
    assert.equal(meta.completeness, "partial");
    assert.deepEqual(meta.omittedFields, ["cmv"]);
    assert.deepEqual(meta.requestedPeriod, { period: "1d", dateFrom: null, dateTo: null });
  });

  it("rejects an invalid credential without touching data or the audit", async () => {
    const { service, entries, dispatched } = await setup();
    await assert.rejects(service.execute("list_accounts", "nope", {}, NOW), (error: unknown) => error instanceof McpAuthorizationError && error.code === "UNAUTHENTICATED");
    assert.equal(entries.length + dispatched.length, 0, "unknown credentials have no connection to audit");
  });

  it("answers FORBIDDEN identically for accounts outside the connection and audits each denial", async () => {
    const { service, entries, token, access } = await setup();
    access.accounts.set("other", [account("foreign")]);
    for (const id of ["acc-3", "foreign", "missing"]) {
      await assert.rejects(
        service.execute("get_sales_overview", token, { marketplaceAccountIds: [id] }, NOW),
        (error: unknown) => error instanceof McpAuthorizationError && error.code === "FORBIDDEN",
      );
    }
    assert.deepEqual(entries.map((entry) => [entry.outcome, entry.errorCode]), [["DENIED", "FORBIDDEN"], ["DENIED", "FORBIDDEN"], ["DENIED", "FORBIDDEN"]]);
    await assert.rejects(
      service.execute("get_ad_campaign_detail", token, { marketplaceAccountId: "acc-3", campaignId: "c" }, NOW),
      (error: unknown) => error instanceof McpAuthorizationError && error.code === "FORBIDDEN",
    );
  });

  it("applies the requested subset instead of expanding to every account of the connection", async () => {
    const { service, dispatched, token } = await setup();
    await service.execute("get_sales_overview", token, { marketplaceAccountIds: ["acc-2"] }, NOW);
    assert.deepEqual(dispatched[0].accountIds, ["acc-2"]);
  });

  it("audits denials for members without the permission and for unsupported restrictions", async () => {
    const { service, entries, token, access } = await setup({ userId: "member-1" });
    access.identities.set("member-1", ownerIdentity("member-1", {
      membership: { ownerId: "owner-1", isActive: true, deletedAt: null, permissions: { "ads.campaigns": { access: "read", hiddenMetrics: ["spend"] } } },
    }));
    await assert.rejects(service.execute("get_financial_dre", token, { month: "2026-10" }, NOW), (e: unknown) => e instanceof McpAuthorizationError && e.code === "FORBIDDEN");
    await assert.rejects(service.execute("list_ad_campaigns", token, {}, NOW), (e: unknown) => e instanceof McpToolError && e.code === "FORBIDDEN");
    assert.deepEqual(entries.map((entry) => [entry.outcome, entry.errorCode]), [["DENIED", "FORBIDDEN"], ["DENIED", "FORBIDDEN"]]);
  });

  it("maps validation errors and unexpected failures to uniform codes without leaking messages", async () => {
    const { service, entries, token, setBehavior } = await setup();
    setBehavior(async () => {
      throw new BadRequestException("secret detail from a query");
    });
    await assert.rejects(service.execute("get_sales_overview", token, {}, NOW), (e: unknown) => e instanceof McpToolError && e.code === "INVALID_ARGUMENTS" && !JSON.stringify(e).includes("secret"));
    setBehavior(async () => {
      throw new Error("postgres://user:password@host");
    });
    await assert.rejects(service.execute("get_sales_overview", token, {}, NOW), (e: unknown) => e instanceof McpToolError && e.code === "UNAVAILABLE" && !String(e.message).includes("password"));
    assert.deepEqual(entries.map((entry) => [entry.outcome, entry.errorCode]), [["FAILED", "INVALID_ARGUMENTS"], ["FAILED", "UNAVAILABLE"]]);
  });

  it("keeps tool errors raised by read services and audits them", async () => {
    const { service, entries, token, setBehavior } = await setup();
    setBehavior(async () => {
      throw new McpToolError("INVALID_ARGUMENTS", "bad range");
    });
    await assert.rejects(service.execute("get_sales_trend", token, {}, NOW), (e: unknown) => e instanceof McpToolError && e.detail === "bad range");
    assert.equal(entries[0].errorCode, "INVALID_ARGUMENTS");
  });

  it("does not return data when the audit record cannot be written (fail closed)", async () => {
    const { service, token } = await setup({ failAudit: true });
    await assert.rejects(service.execute("get_sales_overview", token, {}, NOW), (e: unknown) => e instanceof McpToolError && e.code === "UNAVAILABLE");
  });

  it("re-authorizes on every call: a revoked connection stops answering", async () => {
    const { service, token, connections } = await setup();
    await service.execute("list_accounts", token, {}, NOW);
    await connections.revoke("conn-1", "owner-1", "owner-1", NOW);
    await assert.rejects(service.execute("list_accounts", token, {}, NOW), (e: unknown) => e instanceof McpAuthorizationError && e.code === "UNAUTHENTICATED");
  });

  it("passes the effective subset to campaign detail, DRE and entries, never the whole connection scope", async () => {
    const { service, dispatched, token } = await setup();
    await service.execute("get_ad_campaign_detail", token, { marketplaceAccountId: "acc-2", campaignId: "c1" }, NOW);
    await service.execute("get_financial_dre", token, { month: "2026-10", marketplaceAccountId: "acc-1" }, NOW);
    await service.execute("list_financial_entries", token, { dateFrom: "2026-10-01", dateTo: "2026-10-31", marketplaceAccountIds: ["acc-2"] }, NOW);
    await service.execute("get_financial_dre", token, { month: "2026-10" }, NOW);
    assert.deepEqual(dispatched.map((item) => item.accountIds), [["acc-2"], ["acc-1"], ["acc-2"], ["acc-1", "acc-2"]]);
  });

  it("marks lastUsedAt only after a successful query with proven data presence", async () => {
    const { service, connections, token, setBehavior } = await setup();
    await service.execute("get_sales_overview", token, {}, NOW);
    assert.equal(connections.touches.length, 0, "no proof of data (a summary count of 2 proves nothing)");
    setBehavior(async () => readResult({ dataPresent: false, resultCount: 1 }));
    await service.execute("get_sales_overview", token, {}, NOW);
    assert.equal(connections.touches.length, 0);
    setBehavior(async () => readResult({ dataPresent: true }));
    await service.execute("get_sales_overview", token, {}, NOW);
    assert.deepEqual(connections.touches.map((touch) => touch.id), ["conn-1"]);
    await service.authenticate(token, NOW);
    assert.equal(connections.touches.length, 1, "initialize/list/ping admission never touches");
  });

  it("does not mark use for list_accounts without accounts, errors, denials or audit failure", async () => {
    const { service, connections, token, setBehavior, access } = await setup();
    setBehavior(async () => {
      throw new McpToolError("INVALID_ARGUMENTS");
    });
    await assert.rejects(service.execute("get_sales_overview", token, {}, NOW));
    await assert.rejects(service.execute("get_sales_overview", token, { marketplaceAccountIds: ["acc-3"] }, NOW));
    access.accounts.set("owner-1", []);
    const none = await service.execute("list_accounts", token, {}, NOW);
    assert.equal(none.resultCount, 0);
    assert.equal(connections.touches.length, 0);
    access.accounts.set("owner-1", [account("acc-1")]);
    await service.execute("list_accounts", token, {}, NOW);
    assert.equal(connections.touches.length, 1, "listing existing authorized accounts is proven presence");
    const failing = await setup({ failAudit: true });
    failing.setBehavior(async () => readResult({ dataPresent: true }));
    await assert.rejects(failing.service.execute("get_sales_overview", failing.token, {}, NOW));
    assert.equal(failing.connections.touches.length, 0);
  });

  it("answers a campaign that does not exist in the effective account like any other failure, without touching lastUsedAt", async () => {
    const { service, entries, token, setBehavior, connections } = await setup();
    const { NotFoundException } = createRequire(join(__dirname, "../../../../../core/package.json"))("@nestjs/common");
    setBehavior(async () => {
      throw new NotFoundException("Campaign c-foreign not found");
    });
    const args = { marketplaceAccountId: "acc-1", campaignId: "c-foreign" };
    const missing = await service.execute("get_ad_campaign_detail", token, args, NOW).catch((error: unknown) => error);
    assert.ok(missing instanceof McpToolError);
    assert.equal(missing.code, "UNAVAILABLE");
    assert.ok(!JSON.stringify(missing).includes("c-foreign"), "the identifier is not echoed back");
    // A campaign of the tenant's other account is also invisible: the effective scope is the single requested account.
    const foreign = await service.execute("get_ad_campaign_detail", token, { marketplaceAccountId: "acc-3", campaignId: "c1" }, NOW).catch((error: unknown) => error);
    assert.ok(foreign instanceof McpAuthorizationError && foreign.code === "FORBIDDEN");
    assert.deepEqual(entries.map((entry) => [entry.outcome, entry.errorCode]), [["FAILED", "UNAVAILABLE"], ["DENIED", "FORBIDDEN"]]);
    assert.equal(connections.touches.length, 0, "no data was served, so the connection is not marked as used");
  });

  it("authenticates without running a tool and returns only verified subject ids", async () => {
    const { service, token, entries, dispatched, connections } = await setup();
    assert.deepEqual(await service.authenticate(token, NOW), { connectionId: "conn-1", ownerId: "owner-1", userId: "owner-1" });
    assert.equal(entries.length + dispatched.length, 0);
    await connections.revoke("conn-1", "owner-1", "owner-1", NOW);
    await assert.rejects(service.authenticate(token, NOW), McpAuthorizationError);
  });
});

describe("McpToolService defaults and failures before an identity is known", () => {
  it("authenticate and execute use the current instant when none is given", async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW.getTime() });
    try {
      const { service, token } = await setup();
      assert.deepEqual(await service.authenticate(token), { connectionId: "conn-1", ownerId: "owner-1", userId: "owner-1" });
      const output = await service.execute("list_accounts", token, {});
      assert.equal(output.meta.generatedAt, NOW.toISOString());
    } finally {
      mock.timers.reset();
    }
  });

  it("an unknown tool name is refused as invalid arguments, before any authorization, audit or read", async () => {
    const { service, token, entries, dispatched } = await setup();
    await assert.rejects(service.execute("drop_tables" as never, token, {} as never, NOW), (error: unknown) => error instanceof McpToolError && error.code === "INVALID_ARGUMENTS");
    assert.equal(entries.length + dispatched.length, 0);
  });

  it("an infrastructure failure before the connection is resolved is UNAVAILABLE and leaves no audit record (no identity to attribute)", async () => {
    const { service, token, entries, access, dispatched } = await setup();
    access.findSubscription = async () => {
      throw new Error("postgres://user:secret@host failed");
    };
    const failure = await service.execute("list_accounts", token, {}, NOW).catch((error: unknown) => error);
    assert.ok(failure instanceof McpToolError && failure.code === "UNAVAILABLE");
    assert.ok(!JSON.stringify(failure).includes("secret"));
    assert.equal(entries.length, 0);
    assert.equal(dispatched.length, 0);
  });
});

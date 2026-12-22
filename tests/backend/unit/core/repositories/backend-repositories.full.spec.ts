import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { PromotionMutationRepository } from "@orbmetrics/core/promotions/promotion-mutation.repository";
import { SupportRepository } from "@orbmetrics/core/support/support.repository";
import { MemberInviteRepository } from "@orbmetrics/core/team/member-invite.repository";

const now = new Date("2026-08-21T12:00:00.000Z");

function promotionInput(items: Array<Record<string, unknown>> = []) {
  return {
    ownerId: "owner-1", requestedByUserId: "user-1", marketplaceAccountId: "account-1",
    marketplace: "MERCADO_LIVRE", operation: "CREATE", sourcePromotionId: null,
    campaignMlId: null, campaignType: null, name: "Campanha", startDate: now,
    finishDate: new Date("2026-08-31T12:00:00.000Z"), items,
  };
}

describe("PromotionMutationRepository", () => {
  it("cria requisições com identidade, configuração e itens opcionais", async () => {
    const creates: any[] = [];
    const repository = new PromotionMutationRepository({ promotionMutationRequest: {
      create: async (args: any) => { creates.push(args); return args.data; },
    } } as never);

    await repository.createRequest(promotionInput() as never, {});
    await repository.createRequest({
      ...promotionInput([{ mlItemId: "MLB1", dealPrice: 10, listingPrice: 20 }]),
      composerConfig: { mode: "automatic" }, sourcePromotionId: "promo-1",
    } as never, { id: "request-1", jobId: "job-1" });

    assert.equal(creates[0].data.items, undefined);
    assert.equal(creates[1].data.id, "request-1");
    assert.equal(creates[1].data.items.create[0].listingPriceRequested, 20);
  });

  it("consulta escopos, detalhe, IDs e páginas com filtros", async () => {
    const calls: any[] = [];
    const requestModel = {
      findUnique: async (args: any) => { calls.push(args); return { id: "request-1" }; },
      findMany: async (args: any) => { calls.push(args); return [{ id: "request-1" }]; },
      findFirst: async (args: any) => { calls.push(args); return { composerConfig: { mode: "manual" } }; },
    };
    let itemTotal = 3;
    const itemModel = {
      findMany: async (args: any) => { calls.push(args); return args.select ? [{ mlItemId: "MLB1" }] : [{ id: "item-1" }]; },
      count: async (args: any) => { calls.push(args); return itemTotal; },
    };
    const repository = new PromotionMutationRepository({
      promotionMutationRequest: requestModel, promotionMutationItem: itemModel,
    } as never);

    assert.equal((await repository.findWithItems("request-1"))?.id, "request-1");
    assert.deepEqual(await repository.findActiveForScope("owner", []), []);
    assert.equal((await repository.findActiveForScope("owner", ["a1"])).length, 1);
    assert.deepEqual(await repository.findRecentForScope("owner", [], now), []);
    assert.equal((await repository.findRecentForScope("owner", ["a1"], now, 2)).length, 1);
    assert.equal(await repository.findOwnedDetail("r", "o", []), null);
    assert.equal(((await repository.findOwnedDetail("r", "o", ["a1"])) as any)?.composerConfig.mode, "manual");
    assert.deepEqual(await repository.findItemIds("r"), ["MLB1"]);
    const page = await repository.findItemsPage({ requestId: "r", itemStatus: "FAILED", search: " MLB ", catalogExternalIds: ["MLB2"], page: 9, pageSize: 2 });
    assert.deepEqual({ page: page.page, total: page.total, totalPages: page.totalPages }, { page: 2, total: 3, totalPages: 2 });
    itemTotal = 0;
    assert.deepEqual((await repository.findItemsPage({ requestId: "r", search: "", page: 1, pageSize: 20 })).items, []);
    assert.deepEqual(await repository.findLatestComposerConfigForCampaign("a", "c"), { mode: "manual" });
    requestModel.findFirst = async () => null as never;
    assert.equal(await repository.findLatestComposerConfigForCampaign("a", "c"), null);
    assert.equal(calls.some((call) => call.where?.OR?.length === 2), true);
  });

  it("persiste estados, preços, contadores e resultados terminais", async () => {
    const requestUpdates: any[] = [];
    const itemUpdates: any[] = [];
    let terminalCount = 1;
    let pendingCount = 2;
    const tx = {
      promotionMutationRequest: { update: async (args: any) => { requestUpdates.push(args); return args.data; } },
      promotionMutationItem: {
        update: async (args: any) => { itemUpdates.push(args); return args.data; },
        updateMany: async (args: any) => { itemUpdates.push(args); return { count: args.where.status === "PENDING" ? pendingCount : terminalCount }; },
      },
    };
    const repository = new PromotionMutationRepository({
      ...tx, $transaction: async (operation: (client: typeof tx) => unknown) => operation(tx),
    } as never);

    await repository.markStatus("r", "QUEUED");
    await repository.markStatus("r", "FAILED", { error: null, startedAt: now, finishedAt: now, campaignMlId: "c", campaignType: "DEAL" });
    await repository.setCampaignCreated("r", { id: "c", type: "DEAL" });
    await repository.markItemSuccess("r", "MLB1");
    terminalCount = 0;
    await repository.markItemFailed("r", "MLB2", "x".repeat(2100));
    await repository.markItemTransientRetry("r", "MLB3", "retry");
    assert.equal(await repository.markPendingItemsFailed("r", "fatal"), 2);
    pendingCount = 0;
    assert.equal(await repository.markPendingItemsFailed("r", "fatal"), 0);
    await repository.markListingPriceApplied("r", "MLB1", { before: 100, requested: 90 });
    await repository.markListingPriceRollback("r", "MLB1", "ROLLED_BACK", null);
    await repository.markListingPriceRollback("r", "MLB2", "FAILED", "x".repeat(2100));
    await repository.finish("r", "PARTIAL", { totalItems: 2, processedItems: 2, successItems: 1, failedItems: 1 });
    await repository.fail("r", "x".repeat(2100));

    assert.equal(requestUpdates.some((entry) => entry.data.successItems?.increment === 1), true);
    assert.equal(itemUpdates.some((entry) => entry.data.attempts === undefined), true);
    assert.equal(requestUpdates[requestUpdates.length - 1].data.error.length, 2000);
  });

  it("recalcula contadores a partir dos itens", async () => {
    const writes: any[] = [];
    let read = 0;
    const repository = new PromotionMutationRepository({
      promotionMutationItem: { count: async () => [3, 2, 6][read++] },
      promotionMutationRequest: { update: async (args: any) => writes.push(args) },
    } as never);
    assert.deepEqual(await repository.refreshCounters("r"), {
      totalItems: 6, processedItems: 5, successItems: 3, failedItems: 2,
    });
    assert.equal(writes[0].data.processedItems, 5);
  });
});

describe("SupportRepository", () => {
  it("delega operações simples e transforma relações do ticket", async () => {
    const calls: string[] = [];
    const ticket = { id: "t1", user: { id: "u1", name: "N", email: "e@x.com", marketplaceAccounts: [{ id: "a1" }] } };
    const model = (name: string) => ({
      create: async ({ data }: any) => { calls.push(`${name}.create`); return data; },
      findUnique: async () => name === "ticket" ? ticket : { id: "a1" },
      findMany: async () => [ticket], update: async ({ data }: any) => data,
      count: async () => 2,
    });
    const repository = new SupportRepository({
      supportTicket: model("ticket"), supportMessage: model("message"),
      supportAttachment: model("attachment"), supportStatusHistory: model("history"),
    } as never);
    const found = await repository.findTicketById("t1");
    assert.deepEqual(found?.marketplaceAccounts, [{ id: "a1" }]);
    assert.equal("marketplaceAccounts" in (found?.user as object), false);
    await repository.createTicket({ id: "t" } as never);
    await repository.findTicketsByUserId("u1");
    await repository.updateTicket("t", { status: "OPEN" } as never);
    await repository.createMessage({ id: "m" } as never);
    await repository.createAttachment({ id: "a" } as never);
    assert.equal((await repository.findAttachmentById("a"))?.id, "a1");
    assert.equal(await repository.countAttachmentsByTicketId("t"), 2);
    await repository.createStatusHistory({ id: "h" } as never);
    assert.deepEqual(calls, ["ticket.create", "message.create", "attachment.create", "history.create"]);
  });

  it("retorna nulo, lista com filtros e aplica paginação padrão ou explícita", async () => {
    const queries: any[] = [];
    let ticket: any = null;
    const prisma = {
      supportTicket: {
        findUnique: async () => ticket,
        findMany: async (args: any) => { queries.push(args); return ticket ? [ticket] : []; },
        count: async (args: any) => { queries.push(args); return ticket ? 1 : 0; },
      },
    };
    const repository = new SupportRepository(prisma as never);
    assert.equal(await repository.findTicketById("missing"), null);
    assert.deepEqual(await repository.listTickets({} as never), { tickets: [], total: 0 });
    ticket = { id: "t", user: { id: "u", name: "N", email: "e", marketplaceAccounts: [] } };
    const result = await repository.listTickets({
      status: "OPEN", reason: "OTHER", userId: "u", assignedAdminId: "a", unassigned: true,
      dateFrom: "2026-08-01", dateTo: "2026-08-21", limit: 5, offset: 10,
    } as never);
    assert.equal(result.total, 1);
    assert.deepEqual(result.tickets[0]?.marketplaceAccounts, []);
    assert.equal(queries[queries.length - 2].take, 5);
    assert.equal(queries[queries.length - 2].skip, 10);
    assert.equal(queries[queries.length - 2].where.assignedAdminId, null);
  });

  it("consulta polling e agrega todos os status conhecidos", async () => {
    let groups: any[] = [
      { status: "OPEN", _count: { id: 1 } }, { status: "WAITING_ADMIN", _count: { id: 2 } },
      { status: "WAITING_USER", _count: { id: 3 } }, { status: "RESOLVED", _count: { id: 4 } },
      { status: "CLOSED", _count: { id: 5 } }, { status: "UNKNOWN", _count: { id: 9 } },
    ];
    const repository = new SupportRepository({ supportTicket: {
      findUnique: async () => ({ status: "OPEN" }), groupBy: async () => groups,
    } } as never);
    assert.deepEqual(await repository.pollTicket("t"), { status: "OPEN" });
    assert.deepEqual(await repository.countsByStatus(), { open: 1, waitingAdmin: 2, waitingUser: 3, resolved: 4, closed: 5 });
    groups = [];
    assert.deepEqual(await repository.countsByStatus(), { open: 0, waitingAdmin: 0, waitingUser: 0, resolved: 0, closed: 0 });
  });
});

describe("MemberInviteRepository", () => {
  function repositoryFor(tx: Record<string, unknown>) {
    return new MemberInviteRepository({ $transaction: async (operation: (client: unknown) => unknown) => operation(tx) } as never);
  }

  it("valida role e usuário antes de criar convite normalizado", async () => {
    const tx: any = {
      role: { findFirst: async () => null }, user: { findFirst: async () => null },
      memberInvite: { upsert: async ({ create }: any) => create },
    };
    const input = { ownerId: "o", email: " User@Example.COM ", roleId: "r", tokenHash: "h", expiresAt: now };
    assert.equal((await repositoryFor(tx).upsert(input)).status, "role_not_owned");
    tx.role.findFirst = async () => ({ id: "r" });
    tx.user.findFirst = async () => ({ id: "existing" });
    assert.equal((await repositoryFor(tx).upsert(input)).status, "account_exists");
    tx.user.findFirst = async () => null;
    const result = await repositoryFor(tx).upsert(input);
    assert.equal(result.status, "created");
    assert.equal(result.status === "created" && result.invite.email, "user@example.com");
  });

  it("aceita convite e cobre estados inválido, role e conta existente", async () => {
    const invite: any = { id: "i", ownerId: "o", roleId: "r", email: "USER@EXAMPLE.COM", expiresAt: new Date("2099-01-01") };
    const tx: any = {
      memberInvite: { findUnique: async () => invite, deleteMany: async () => ({ count: 1 }) },
      role: { findFirst: async () => ({ id: "r" }) }, user: { findFirst: async () => null, create: async ({ data }: any) => ({ id: "u", ...data }) },
      member: { create: async () => ({}) },
    };
    const accepted = await repositoryFor(tx).accept({ tokenHash: "h", name: "User", phoneNumber: "123" });
    assert.equal(accepted.status, "accepted");
    assert.equal(accepted.status === "accepted" && accepted.user.email, "user@example.com");
    tx.memberInvite.findUnique = async () => null;
    assert.equal((await repositoryFor(tx).accept({ tokenHash: "h", name: "U" })).status, "invalid");
    tx.memberInvite.findUnique = async () => invite;
    tx.role.findFirst = async () => null;
    assert.equal((await repositoryFor(tx).accept({ tokenHash: "h", name: "U" })).status, "role_not_owned");
    tx.role.findFirst = async () => ({ id: "r" });
    tx.user.findFirst = async () => ({ id: "u" });
    assert.equal((await repositoryFor(tx).accept({ tokenHash: "h", name: "U" })).status, "account_exists");
    tx.user.findFirst = async () => null;
    tx.memberInvite.deleteMany = async () => ({ count: 0 });
    assert.equal((await repositoryFor(tx).accept({ tokenHash: "h", name: "U" })).status, "invalid");
  });

  it("converte conflito conhecido e delega consultas e exclusão", async () => {
    const error = new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2002", clientVersion: "test" });
    const repository = new MemberInviteRepository({
      $transaction: async () => { throw error; },
      memberInvite: {
        findUnique: async ({ where }: any) => where,
        findMany: async () => [{ id: "i" }], delete: async () => ({}),
      },
    } as never);
    assert.equal((await repository.accept({ tokenHash: "h", name: "U" })).status, "account_exists");
    assert.equal((await repository.findByTokenHash("h") as any).token, "h");
    assert.equal((await repository.findById("i") as any).id, "i");
    assert.equal((await repository.findAllByOwnerId("o")).length, 1);
    await repository.delete("i");
  });
});

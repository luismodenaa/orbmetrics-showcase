import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SupportAuthorType, SupportTicketStatus } from "@prisma/client";
import { SupportService } from "@orbmetrics/core/support/support.service";

const baseTicket = {
  id: "ticket-abcdef",
  userId: "user-1",
  requesterUserId: "user-1",
  reason: "Dúvida & acesso",
  subject: "Assunto <seguro>",
  description: "Descrição do problema",
  status: SupportTicketStatus.WAITING_ADMIN,
  userChatLocked: false,
  userMessagesRemaining: 1,
  createdAt: new Date(),
  updatedAt: new Date("2026-08-21T12:00:00.000Z"),
  messages: [
    { id: "visible", visibleToUser: true, body: "pública" },
    { id: "internal", visibleToUser: false, body: "interna" },
  ],
};

type Options = {
  ticket?: Record<string, any> | null;
  attachment?: Record<string, any> | null;
  user?: Record<string, any> | null;
  config?: Record<string, unknown>;
  createMessage?: Record<string, any>;
  poll?: Record<string, any> | null;
};

function createHarness(options: Options = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  let currentTicket = options.ticket === undefined ? { ...baseTicket } : options.ticket;
  const repoDefaults: Record<string, unknown> = {
    createTicket: { ...baseTicket, status: SupportTicketStatus.OPEN },
    updateTicket: currentTicket,
    createStatusHistory: undefined,
    findTicketsByUserId: [currentTicket],
    findTicketById: currentTicket,
    createMessage: options.createMessage ?? {
      id: "message-1", body: "mensagem", visibleToUser: true,
    },
    pollTicket: options.poll === undefined ? { status: currentTicket?.status, messages: [] } : options.poll,
    listTickets: { tickets: currentTicket ? [currentTicket] : [], total: currentTicket ? 1 : 0 },
    countsByStatus: { OPEN: 1 },
    countAttachmentsByTicketId: 0,
    createAttachment: {
      id: "attachment-1", ticketId: currentTicket?.id, storageKey: "support/file.png",
    },
    findAttachmentById: options.attachment === undefined
      ? { id: "attachment-1", ticketId: currentTicket?.id ?? "ticket-abcdef", storageKey: "support/file.png" }
      : options.attachment,
  };
  const repo = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ target: "repo", method, args });
      if (method === "updateTicket") {
        currentTicket = currentTicket ? { ...currentTicket, ...(args[1] as object) } : null;
        return currentTicket;
      }
      return repoDefaults[method];
    },
  });
  const notification = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ target: "notification", method, args });
    },
  });
  const users = {
    findById: async (...args: unknown[]) => {
      calls.push({ target: "users", method: "findById", args });
      return options.user === undefined
        ? { id: "user-1", name: "Maria <Silva>", email: "maria@example.com" }
        : options.user;
    },
  };
  const storage = {
    uploadFile: async (...args: unknown[]) => {
      calls.push({ target: "storage", method: "uploadFile", args });
    },
    createDownloadUrl: async (...args: unknown[]) => {
      calls.push({ target: "storage", method: "createDownloadUrl", args });
      return "https://storage.example/signed";
    },
  };
  const config = {
    get: <T>(key: string): T | undefined => options.config?.[key] as T | undefined,
  };
  const service = new SupportService(
    repo as never,
    notification as never,
    users as never,
    storage as never,
    config as never,
  );
  return { calls, service };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const statusOf = (error: unknown) => (error as { getStatus?: () => number }).getStatus?.();

describe("SupportService", () => {
  it("abre ticket, registra transição e notifica com HTML escapado", async () => {
    const { calls, service } = createHarness({ config: { SUPPORT_EMAIL_TO: "support@example.com" } });
    const ticket = await service.createTicket("user-1", {
      reason: "Dúvida & acesso",
      subject: "Assunto <seguro>",
      description: "Descrição com <script>alert(1)</script>",
    } as never, "requester-1");
    await flush();
    assert.equal(ticket.status, SupportTicketStatus.WAITING_ADMIN);
    const created = calls.find((call) => call.method === "createTicket")!;
    assert.equal((created.args[0] as any).requesterUserId, "requester-1");
    assert.equal(calls.some((call) => call.method === "createStatusHistory"), true);
    const email = calls.find((call) => call.method === "sendEmail")!;
    assert.equal(email.args[0], "support@example.com");
    assert.equal(String(email.args[2]).includes("&lt;seguro&gt;"), true);
    assert.equal(calls.some((call) => call.method === "sendDiscordAlert"), true);
  });

  it("lista tickets e oculta mensagens internas do usuário", async () => {
    const { service } = createHarness();
    assert.equal((await service.getUserTickets("user-1")).length, 1);
    const ticket = await service.getTicketForUser("ticket-abcdef", "user-1");
    assert.deepEqual(ticket.messages.map((message) => message.id), ["visible"]);

    await assert.rejects(createHarness({ ticket: null }).service.getTicketForUser("missing", "user-1"),
      (error) => statusOf(error) === 404);
    await assert.rejects(createHarness().service.getTicketForUser("ticket-abcdef", "other"),
      (error) => statusOf(error) === 403);
  });

  it("adiciona mensagem do usuário, consome cota e notifica ao bloquear", async () => {
    const { calls, service } = createHarness({
      createMessage: { id: "message-1", body: "Resposta & detalhes", visibleToUser: true },
    });
    const message = await service.addUserMessage("ticket-abcdef", "user-1", { body: "Resposta & detalhes" }, "requester-1");
    await flush();
    assert.equal(message.id, "message-1");
    const created = calls.find((call) => call.method === "createMessage")!;
    assert.equal((created.args[0] as any).authorType, SupportAuthorType.USER);
    assert.equal((created.args[0] as any).authorUserId, "requester-1");
    const update = calls.find((call) => call.method === "updateTicket")!;
    assert.equal((update.args[1] as any).userChatLocked, true);
    assert.equal(calls.some((call) => call.method === "sendDiscordAlert"), true);
  });

  it("mantém chat aberto com saldo e recusa estados inválidos", async () => {
    const open = createHarness({ ticket: { ...baseTicket, userMessagesRemaining: 2 } });
    await open.service.addUserMessage("ticket-abcdef", "user-1", { body: "primeira" });
    assert.equal(open.calls.some((call) => call.method === "sendEmail"), false);

    const cases = [
      { ticket: null, status: 404 },
      { ticket: { ...baseTicket, userId: "other" }, status: 403 },
      { ticket: { ...baseTicket, status: SupportTicketStatus.CLOSED }, status: 403 },
      { ticket: { ...baseTicket, userChatLocked: true }, status: 403 },
      { ticket: { ...baseTicket, userMessagesRemaining: 0 }, status: 403 },
    ];
    for (const entry of cases) {
      await assert.rejects(
        createHarness({ ticket: entry.ticket }).service.addUserMessage("ticket", "user-1", { body: "x" }),
        (error) => statusOf(error) === entry.status,
      );
    }
  });

  it("marca leitura, faz polling e valida propriedade", async () => {
    const { calls, service } = createHarness();
    await service.markReadByUser("ticket-abcdef", "user-1");
    assert.equal((calls.find((call) => call.method === "updateTicket")!.args[1] as any).lastReadByUserAt instanceof Date, true);
    assert.deepEqual(await service.pollTicket("ticket-abcdef", "user-1"), {
      status: SupportTicketStatus.WAITING_ADMIN, messages: [],
    });
    await assert.rejects(createHarness({ poll: null }).service.pollTicket("ticket", "user-1"),
      (error) => statusOf(error) === 404);
    await assert.rejects(createHarness({ ticket: { ...baseTicket, userId: "other" } }).service.markReadByUser("ticket", "user-1"),
      (error) => statusOf(error) === 403);
  });

  it("executa operações administrativas e valida tickets ausentes", async () => {
    const { calls, service } = createHarness();
    assert.equal((await service.listAllTickets({ page: 1, limit: 20 } as never)).total, 1);
    assert.equal((await service.getTicketForAdmin("ticket-abcdef")).id, "ticket-abcdef");
    assert.equal((await service.assignTicket("ticket-abcdef", "admin-1")).assignedAdminId, "admin-1");
    assert.equal((await service.lockChat("ticket-abcdef", "admin-1")).userChatLocked, true);
    assert.equal((await service.unlockChat("ticket-abcdef", "admin-1", { allowedMessages: 3 })).userMessagesRemaining, 3);
    await service.markReadByAdmin("ticket-abcdef");
    assert.deepEqual(await service.getStatusCounts(), { OPEN: 1 });
    assert.equal(calls.some((call) => call.method === "listTickets"), true);

    const missing = createHarness({ ticket: null }).service;
    await assert.rejects(missing.getTicketForAdmin("missing"), (error) => statusOf(error) === 404);
    await assert.rejects(missing.assignTicket("missing", "admin"), (error) => statusOf(error) === 404);
    await assert.rejects(missing.lockChat("missing", "admin"), (error) => statusOf(error) === 404);
    await assert.rejects(missing.unlockChat("missing", "admin", { allowedMessages: 1 }), (error) => statusOf(error) === 404);
  });

  it("responde como admin, libera cota e notifica somente mensagem pública", async () => {
    const { calls, service } = createHarness();
    const message = await service.addAdminMessage("ticket-abcdef", "admin-1", {
      body: "Pode responder",
      visibleToUser: true,
      allowedUserMessages: 2,
    });
    await flush();
    assert.equal(message.id, "message-1");
    const update = calls.find((call) => call.method === "updateTicket")!;
    assert.equal((update.args[1] as any).status, SupportTicketStatus.WAITING_USER);
    assert.equal(calls.some((call) => call.method === "createOnce"), true);

    const internal = createHarness({ createMessage: { id: "internal", body: "nota", visibleToUser: false } });
    await internal.service.addAdminMessage("ticket-abcdef", "admin-1", {
      body: "nota", visibleToUser: false,
    });
    assert.equal(internal.calls.some((call) => call.method === "createOnce"), false);

    await assert.rejects(createHarness({ ticket: null }).service.addAdminMessage("missing", "admin", { body: "x" }),
      (error) => statusOf(error) === 404);
    await assert.rejects(createHarness({ ticket: { ...baseTicket, status: SupportTicketStatus.CLOSED } }).service.addAdminMessage("ticket", "admin", { body: "x" }),
      (error) => statusOf(error) === 403);
  });

  it("registra transições e notifica resolução ou encerramento", async () => {
    const resolved = createHarness();
    const result = await resolved.service.updateStatus("ticket-abcdef", "admin-1", {
      status: SupportTicketStatus.RESOLVED,
    });
    await flush();
    assert.equal(result.userChatLocked, true);
    assert.equal(resolved.calls.some((call) => call.method === "createOnce"), true);
    assert.equal(String(resolved.calls.find((call) => call.method === "sendEmail")!.args[1]).includes("resolvido"), true);

    const closed = createHarness();
    await closed.service.updateStatus("ticket-abcdef", "admin-1", { status: SupportTicketStatus.CLOSED });
    await flush();
    assert.equal(String(closed.calls.find((call) => call.method === "sendEmail")!.args[1]).includes("encerrado"), true);

    const unchanged = createHarness({ ticket: { ...baseTicket, status: SupportTicketStatus.RESOLVED } });
    await unchanged.service.updateStatus("ticket-abcdef", "admin-1", { status: SupportTicketStatus.RESOLVED });
    assert.equal(unchanged.calls.some((call) => call.method === "createOnce"), false);

    await assert.rejects(createHarness({ ticket: null }).service.updateStatus("missing", "admin", { status: SupportTicketStatus.OPEN }),
      (error) => statusOf(error) === 404);
  });

  it("envia anexo válido na janela inicial e gera URL assinada", async () => {
    const { calls, service } = createHarness({ config: {
      SUPPORT_INITIAL_ATTACHMENT_GRACE_MS: 300_000,
      SUPPORT_ATTACHMENT_MAX_SIZE_BYTES: 1_000,
      SUPPORT_ATTACHMENT_MAX_PER_TICKET: 2,
      SUPPORT_ATTACHMENT_PREFIX: "tickets",
    } });
    const attachment = await service.uploadAttachment(
      "ticket-abcdef", "user-1", Buffer.from("image"), "evidence.png", "image/png", 5,
    );
    assert.equal(attachment.id, "attachment-1");
    const upload = calls.find((call) => call.method === "uploadFile")!;
    assert.match(String(upload.args[0]), /^tickets\/ticket-abcdef\/.+\.png$/);
    assert.deepEqual(await service.getAttachmentDownloadUrl("attachment-1", "user-1"), {
      url: "https://storage.example/signed",
    });
    assert.deepEqual(await service.getAttachmentDownloadUrlAdmin("attachment-1"), {
      url: "https://storage.example/signed",
    });
  });

  it("valida autorização, estado, tipo, tamanho e limite dos anexos", async () => {
    const invoke = (options: Options, type = "image/png", size = 5) =>
      createHarness(options).service.uploadAttachment(
        "ticket-abcdef", "user-1", Buffer.from("x"), "file", type, size,
      );
    await assert.rejects(invoke({ ticket: null }), (error) => statusOf(error) === 404);
    await assert.rejects(invoke({ ticket: { ...baseTicket, userId: "other" } }), (error) => statusOf(error) === 403);
    await assert.rejects(invoke({ ticket: { ...baseTicket, status: SupportTicketStatus.RESOLVED } }), (error) => statusOf(error) === 403);
    await assert.rejects(invoke({ ticket: { ...baseTicket, status: SupportTicketStatus.CLOSED } }), (error) => statusOf(error) === 403);
    await assert.rejects(invoke({ ticket: {
      ...baseTicket, createdAt: new Date(0), userChatLocked: true, messages: [{ id: "old" }],
    } }), (error) => statusOf(error) === 403);
    await assert.rejects(invoke({}, "application/pdf"), (error) => statusOf(error) === 400);
    await assert.rejects(invoke({ config: { SUPPORT_ATTACHMENT_MAX_SIZE_BYTES: 1 } }, "image/jpeg", 2),
      (error) => statusOf(error) === 400);

    const limited = createHarness({ config: { SUPPORT_ATTACHMENT_MAX_PER_TICKET: 0 } });
    await assert.rejects(limited.service.uploadAttachment(
      "ticket-abcdef", "user-1", Buffer.from("x"), "file.webp", "image/webp", 1,
    ), (error) => statusOf(error) === 400);
  });

  it("protege download ausente, ticket removido e usuário divergente", async () => {
    await assert.rejects(createHarness({ attachment: null }).service.getAttachmentDownloadUrl("missing", "user-1"),
      (error) => statusOf(error) === 404);
    await assert.rejects(createHarness({ attachment: { ticketId: "ticket" }, ticket: null }).service.getAttachmentDownloadUrl("attachment", "user-1"),
      (error) => statusOf(error) === 404);
    await assert.rejects(createHarness({ ticket: { ...baseTicket, userId: "other" } }).service.getAttachmentDownloadUrl("attachment", "user-1"),
      (error) => statusOf(error) === 403);
    await assert.rejects(createHarness({ attachment: null }).service.getAttachmentDownloadUrlAdmin("missing"),
      (error) => statusOf(error) === 404);
  });

  it("aplica defaults de autoria, resposta pública e anexo inicial", async () => {
    const ticket = {
      ...baseTicket,
      subject: null,
      description: "x".repeat(700),
      messages: [],
      createdAt: new Date(),
    };
    const { calls, service } = createHarness({ ticket });

    await service.createTicket("user-1", {
      reason: "Dúvida \"urgente\"",
      subject: null,
      description: "x".repeat(700),
    } as never);
    await service.addAdminMessage("ticket-abcdef", "admin-1", {
      body: "resposta pública",
    });
    await service.updateStatus("ticket-abcdef", "admin-1", {
      status: SupportTicketStatus.OPEN,
    });
    await service.uploadAttachment(
      "ticket-abcdef",
      "user-1",
      Buffer.from("image"),
      "evidence.png",
      "image/png",
      5,
    );
    await flush();

    const created = calls.find((call) => call.method === "createTicket")!;
    assert.equal((created.args[0] as any).requesterUserId, "user-1");
    const adminMessage = calls.find((call) =>
      call.method === "createMessage" &&
      (call.args[0] as any).authorType === SupportAuthorType.ADMIN,
    )!;
    assert.equal((adminMessage.args[0] as any).visibleToUser, true);
    assert.equal(calls.some((call) => call.method === "uploadFile"), true);
    assert.equal(
      calls.some((call) => call.method === "sendEmail" && call.args[0] === "contato@orbmetrics.example"),
      true,
    );
  });

  it("tolera destinatário ausente nas notificações assíncronas", async () => {
    const { calls, service } = createHarness({
      user: null,
      ticket: {
        ...baseTicket,
        subject: null,
        description: "x".repeat(700),
      },
      createMessage: {
        id: "message-1",
        body: "x".repeat(700),
        visibleToUser: true,
      },
    });
    const internal = service as any;

    await internal._notifyTicketOpened({
      ...baseTicket,
      subject: null,
      description: "x".repeat(700),
    });
    await internal._notifyUserReplied(
      { ...baseTicket, subject: null },
      { id: "message-1", body: "x".repeat(700) },
    );
    await internal._notifyAdminReplied(
      { ...baseTicket, subject: null },
      { id: "message-1" },
      false,
      0,
    );
    await internal._notifyTicketResolved(baseTicket);

    assert.equal(calls.some((call) => call.method === "sendDiscordAlert"), true);
    assert.equal(calls.some((call) => call.method === "createOnce"), false);
  });
});

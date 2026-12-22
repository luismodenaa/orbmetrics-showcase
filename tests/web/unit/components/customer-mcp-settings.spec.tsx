import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerMcpSettings } from "@/app/dashboard/mcp/_components/customer-mcp-settings";

const mockUser = { authPurpose: "user_access", timezone: "America/Sao_Paulo", isMember: false };
vi.mock("@/store/auth.store", () => ({
  useAuthStore: (selector: (state: { user: typeof mockUser }) => unknown) => selector({ user: mockUser }),
}));

const overview = {
  eligible: true, ineligibleReason: null,
  entitlement: { plan: "PRO", source: "PAID", endsAt: "2027-01-01T00:00:00.000Z" },
  isMember: false, ownerName: null, endpointUrl: "https://mcp.example.test/mcp",
  limits: { maxActiveConnections: 10, maxExpiryDays: 90, defaultExpiryDays: 30, maxAccounts: 20 },
  tools: [
    { name: "list_accounts", group: "Contas", requiredPermissions: [] },
    { name: "get_sales_overview", group: "Vendas", requiredPermissions: ["dashboard.overview"] },
    { name: "get_sales_trend", group: "Vendas", requiredPermissions: ["dashboard.overview"] },
    { name: "get_top_products", group: "Vendas", requiredPermissions: ["dashboard.overview", "sales.analysis"] },
    { name: "get_ads_overview", group: "Publicidade", requiredPermissions: ["ads.overview"] },
    { name: "list_ad_campaigns", group: "Publicidade", requiredPermissions: ["ads.campaigns"] },
    { name: "get_ad_campaign_detail", group: "Publicidade", requiredPermissions: ["ads.campaignDetail"] },
    { name: "get_ad_items_performance", group: "Publicidade", requiredPermissions: ["ads.items"] },
    { name: "get_financial_dre", group: "Financeiro", requiredPermissions: ["financial.dre"] },
    { name: "list_financial_entries", group: "Financeiro", requiredPermissions: ["financial.entries"] },
  ].map((tool) => ({ ...tool, allowed: true })),
  accounts: [{ id: "account-1", marketplace: "MERCADO_LIVRE", label: "Loja principal" }],
  canRevokeTeamConnections: true,
  copy: { freshness: "Aviso de atualização do contrato", revocation: "Revogação interrompe consultas." },
};

function response(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body };
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/overview")) return response(overview);
    if (init?.method === "POST") return response({ connection: { id: "conn-1" }, token: "omcp_synthetic-secret" }, true, 201);
    return response({ items: [] });
  }));
});

afterEach(() => { mockUser.isMember = false; mockUser.authPurpose = "user_access"; mockUser.timezone = "America/Sao_Paulo"; cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("CustomerMcpSettings", () => {
  it.each([
    ["TRIAL_EXPIRED", "Seu período de avaliação terminou."],
    ["ACCESS_EXPIRED", "Seu acesso terminou."],
    ["SUBSCRIPTION_INACTIVE", "Seu acesso não está ativo"],
    ["NO_SUBSCRIPTION", "Seu acesso atual não permite"],
    ["UNKNOWN_REASON", "Não foi possível confirmar seu acesso"],
  ])("explains why a connection cannot be created for %s", async (reason, copy) => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => String(input).includes("/overview")
      ? response({ ...overview, eligible: false, ineligibleReason: reason })
      : response({ items: [] })));
    render(<CustomerMcpSettings />);

    expect(await screen.findByText(new RegExp(copy))).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Criação indisponível" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Criar conexão" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows a loading status while availability has not resolved", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    render(<CustomerMcpSettings />);

    expect(await screen.findByText("Carregando disponibilidade e conexões…")).toBeTruthy();
  });

  it("shows a recoverable error when the availability request fails", async () => {
    let overviewAttempts = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      if (!String(input).includes("/overview")) return response({ items: [] });
      overviewAttempts += 1;
      if (overviewAttempts === 1) return response({ code: "OVERVIEW_UNAVAILABLE", message: "Falha simulada ao carregar a disponibilidade." }, false, 503);
      return { ok: false, status: 503, json: async () => { throw new Error("invalid json"); } };
    }));
    render(<CustomerMcpSettings />);

    expect((await screen.findByRole("alert")).textContent).toContain("Falha simulada ao carregar a disponibilidade.");
    fireEvent.click(screen.getByRole("button", { name: /Tentar novamente/ }));
    expect(await screen.findByText("Não foi possível concluir a solicitação.")).toBeTruthy();
  });

  it("uses a safe fallback when overview rejects with a non-Error value", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      if (String(input).includes("/overview")) throw "untyped failure";
      return response({ items: [] });
    }));
    render(<CustomerMcpSettings />);

    expect(await screen.findByText("Não foi possível carregar as conexões.")).toBeTruthy();
  });

  it("shows list loading, recovers on refresh, and clears the list error", async () => {
    let listAttempts = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      if (String(input).includes("/overview")) return response(overview);
      listAttempts += 1;
      return listAttempts === 1
        ? Promise.reject("untyped list failure")
        : response({ items: [] });
    }));
    render(<CustomerMcpSettings />);

    expect(await screen.findByText("Não foi possível carregar a lista.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Atualizar conexões" }));
    expect(await screen.findByText("Nenhuma conexão encontrada.")).toBeTruthy();
    expect(screen.queryByText("Não foi possível carregar a lista.")).toBeNull();
    expect(screen.queryByText("O horário do último uso pode atrasar até cinco minutos.")).toBeNull();
  });

  it("ignores a stale list response after switching connection scope", async () => {
    let resolveMine!: (value: ReturnType<typeof response>) => void;
    const mineResponse = new Promise<ReturnType<typeof response>>((resolve) => { resolveMine = resolve; });
    const mine = { id: "mine", name: "Resposta antiga", status: "ACTIVE", createdAt: "2026-01-01T00:00:00.000Z", expiresAt: "2026-02-01T00:00:00.000Z", revokedAt: null, lastUsedAt: null, tokenHint: "omcp_mine…", accounts: [], owner: null };
    const team = { ...mine, id: "team", name: "Resposta atual", tokenHint: "omcp_team…" };
    vi.stubGlobal("fetch", vi.fn((input: string | URL) => {
      const url = String(input);
      if (url.includes("/overview")) return Promise.resolve(response(overview));
      if (url.includes("scope=mine")) return mineResponse;
      return Promise.resolve(response({ items: [team] }));
    }));
    render(<CustomerMcpSettings />);

    fireEvent.click(await screen.findByRole("button", { name: "Equipe" }));
    expect(await screen.findByText("Resposta atual")).toBeTruthy();
    resolveMine(response({ items: [mine] }));
    await waitFor(() => expect(screen.queryByText("Resposta antiga")).toBeNull());
    expect(screen.getByText("Resposta atual")).toBeTruthy();
  });

  it("lists tool permissions and requires explicit consent and account selection", async () => {
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    expect(screen.getByRole("heading", { name: "Como conectar" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Guia do Codex" }).getAttribute("href")).toBe("https://developers.openai.com/resources/docs-mcp");
    expect(screen.queryByText("Plano")).toBeNull();
    expect(screen.queryByText("Endpoint MCP")).toBeNull();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(10);
    const create = screen.getByRole("button", { name: "Criar conexão" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Nome da conexão"), { target: { value: "Claude Code" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Loja principal/ }));
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Autorizo este cliente/ }));
    expect((create as HTMLButtonElement).disabled).toBe(false);
  });

  it("sends consent and account scope, then exposes the token once and clears it on close", async () => {
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    fireEvent.change(screen.getByLabelText("Nome da conexão"), { target: { value: "Claude Code" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Loja principal/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Autorizo este cliente/ }));
    fireEvent.click(screen.getByRole("button", { name: "Criar conexão" }));
    await screen.findByRole("heading", { name: "Conexão criada. Finalize no seu assistente" });
    expect(fetch).toHaveBeenCalledWith("/api/mcp-connections", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ name: "Claude Code", expiresInDays: 30, accountIds: ["account-1"], consent: true }),
    }));
    const token = screen.getByLabelText<HTMLInputElement>("Token MCP, exibido uma vez");
    expect(token.value).toBe("omcp_synthetic-secret");
    const command = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Comando de configuração MCP" });
    expect(command.tagName).toBe("TEXTAREA");
    expect(command.readOnly).toBe(true);
    expect(command.value).toContain("export ORBMETRICS_MCP_TOKEN='omcp_synthetic-secret'");
    fireEvent.focus(command);
    expect(command.selectionStart).toBe(0);
    expect(command.selectionEnd).toBe(command.value.length);
    expect(window.localStorage.getItem("mcp-token")).toBeNull();
    expect(window.sessionStorage.getItem("mcp-token")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByLabelText("Token MCP, exibido uma vez")).toBeNull();
  });

  it("keeps create disabled for an ineligible plan while leaving connection list available", async () => {
    let revoked = false;
    const connection = {
      id: "owned-connection", name: "Cliente próprio", status: "ACTIVE",
      createdAt: "2026-01-01T00:00:00.000Z", expiresAt: "2026-02-01T00:00:00.000Z",
      revokedAt: null, lastUsedAt: null, tokenHint: "omcp_public…", accounts: [], owner: null,
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (String(input).includes("/overview")) return response({ ...overview, eligible: false, ineligibleReason: "PLAN_REQUIRED" });
      if (init?.method === "DELETE") { revoked = true; return response(null, true, 204); }
      return response({ items: revoked ? [{ ...connection, status: "REVOKED", revokedAt: "2026-02-01T00:00:00.000Z" }] : [connection] });
    }));
    render(<CustomerMcpSettings />);
    await screen.findByRole("heading", { name: "Criação indisponível" });
    expect((screen.getByRole("button", { name: "Criar conexão" }) as HTMLButtonElement).disabled).toBe(true);
    await screen.findByText("Cliente próprio");
    expect(screen.getByText("O horário do último uso pode atrasar até cinco minutos.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));
    fireEvent.click(screen.getByRole("button", { name: "Revogar conexão" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/mcp-connections/owned-connection", { method: "DELETE" }));
    expect(fetch).toHaveBeenCalledWith("/api/mcp-connections?scope=mine", { cache: "no-store" });
    const notice = await screen.findByText("Cliente próprio foi revogada.");
    await waitFor(() => expect(document.activeElement).toBe(notice));
    expect(await screen.findByText("Revogada")).toBeTruthy();
  });

  it("keeps the confirmation open and reports an error when revocation fails", async () => {
    const connection = {
      id: "owned-connection", name: "Cliente próprio", status: "ACTIVE",
      createdAt: "2026-01-01T00:00:00.000Z", expiresAt: "2026-02-01T00:00:00.000Z",
      revokedAt: null, lastUsedAt: null, tokenHint: "omcp_public…", accounts: [], owner: null,
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (String(input).includes("/overview")) return response(overview);
      if (init?.method === "DELETE") return response({ message: "Falha simulada ao revogar a conexão." }, false, 503);
      return response({ items: [connection] });
    }));
    render(<CustomerMcpSettings />);

    await screen.findByText("Cliente próprio");
    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));
    fireEvent.click(screen.getByRole("button", { name: "Revogar conexão" }));

    expect(await screen.findAllByText("Falha simulada ao revogar a conexão.")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Revogar conexão?" })).toBeTruthy();
    expect(screen.getByText("Cliente próprio")).toBeTruthy();
  });

  it("cancels revocation without calling the API", async () => {
    const connection = {
      id: "owned-connection", name: "Cliente próprio", status: "ACTIVE",
      createdAt: "2026-01-01T00:00:00.000Z", expiresAt: "2026-02-01T00:00:00.000Z",
      revokedAt: null, lastUsedAt: null, tokenHint: "omcp_public…", accounts: [], owner: null,
    };
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (String(input).includes("/overview")) return response(overview);
      if (init?.method === "DELETE") throw new Error("DELETE must not run after cancel");
      return response({ items: [connection] });
    }));
    render(<CustomerMcpSettings />);
    await screen.findByText("Cliente próprio");
    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("heading", { name: "Revogar conexão?" })).toBeNull();
    expect(screen.getByText("Cliente próprio")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalledWith("/api/mcp-connections/owned-connection", { method: "DELETE" });
  });

  it("limits explicit account selection to the backend maxAccounts", async () => {
    const accounts = Array.from({ length: 21 }, (_, index) => ({ id: `account-${index + 1}`, marketplace: "MERCADO_LIVRE", label: `Loja ${index + 1}` }));
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => String(input).includes("/overview")
      ? response({ ...overview, accounts })
      : response({ items: [] })));
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    const accountCheckboxes = within(screen.getByRole("group", { name: "Contas autorizadas" })).getAllByRole("checkbox");
    for (let index = 0; index < 20; index += 1) fireEvent.click(accountCheckboxes[index]);
    expect(screen.getByRole("checkbox", { name: /Loja 21/ }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("20 de 20 selecionadas")).toBeTruthy();
    fireEvent.click(accountCheckboxes[0]);
    expect(screen.getByText("19 de 20 selecionadas")).toBeTruthy();
  });

  it("guards direct form submission when an account or consent is missing", async () => {
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    fireEvent.change(screen.getByLabelText("Nome da conexão"), { target: { value: "Cliente" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Autorizo este cliente/ }));
    fireEvent.submit(screen.getByLabelText("Nome da conexão").closest("form") as HTMLFormElement);
    expect(fetch).not.toHaveBeenCalledWith("/api/mcp-connections", expect.objectContaining({ method: "POST" }));

    fireEvent.click(screen.getByRole("checkbox", { name: /Loja principal/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Autorizo este cliente/ }));
    fireEvent.submit(screen.getByLabelText("Nome da conexão").closest("form") as HTMLFormElement);
    expect(fetch).not.toHaveBeenCalledWith("/api/mcp-connections", expect.objectContaining({ method: "POST" }));
  });

  it("shows the busy creation state until the server returns", async () => {
    let finishCreate!: (value: ReturnType<typeof response>) => void;
    vi.stubGlobal("fetch", vi.fn((input: string | URL, init?: RequestInit) => {
      if (String(input).includes("/overview")) return Promise.resolve(response(overview));
      if (init?.method === "POST") return new Promise<ReturnType<typeof response>>((resolve) => { finishCreate = resolve; });
      return Promise.resolve(response({ items: [] }));
    }));
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    fireEvent.change(screen.getByLabelText("Nome da conexão"), { target: { value: "Cliente" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Loja principal/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Autorizo este cliente/ }));
    fireEvent.click(screen.getByRole("button", { name: "Criar conexão" }));

    expect(await screen.findByRole("button", { name: "Criando conexão…" })).toBeTruthy();
    finishCreate(response({ connection: { id: "conn-1" }, token: "omcp_synthetic-secret" }, true, 201));
    expect(await screen.findByRole("heading", { name: "Conexão criada. Finalize no seu assistente" })).toBeTruthy();
  });

  it("does not allow creating a connection without the configured endpoint", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => String(input).includes("/overview")
      ? response({ ...overview, endpointUrl: null })
      : response({ items: [] })));
    render(<CustomerMcpSettings />);
    await screen.findByText("Não foi possível liberar novas conexões agora. Tente novamente mais tarde.");
    expect((screen.getByRole("button", { name: "Criar conexão" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Aviso de atualização do contrato")).toBeTruthy();
    expect(screen.queryByText("Endpoint MCP")).toBeNull();
  });

  it("shows an empty-account state and disables creation", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => String(input).includes("/overview")
      ? response({ ...overview, accounts: [] })
      : response({ items: [] })));
    render(<CustomerMcpSettings />);

    expect(await screen.findByText("Nenhuma conta está disponível para autorizar.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Criar conexão" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("renders connection statuses, owner labels, invalid dates, and marketplace fallbacks", async () => {
    mockUser.timezone = "Invalid/Timezone";
    const baseConnection = {
      id: "connection", status: "ACTIVE", createdAt: "2026-01-01T00:00:00.000Z", expiresAt: "not-a-date",
      revokedAt: null, lastUsedAt: null, tokenHint: "omcp_public…", owner: null,
    };
    const connections = [
      { ...baseConnection, id: "owner", name: "Titular", owner: { userId: "1", name: "Ana", isOwner: true }, accounts: [{ id: "1", marketplace: "SHOPEE", label: "Loja Shopee" }] },
      { ...baseConnection, id: "member", name: "Membro", status: "EXPIRED", owner: { userId: "2", name: null, isOwner: false }, accounts: [{ id: "2", marketplace: "AMAZON", label: "Loja Amazon" }] },
      { ...baseConnection, id: "owner-no-name", name: "Titular sem nome", status: "REVOKED", revokedAt: "2026-02-01T00:00:00.000Z", owner: { userId: "1", name: null, isOwner: true }, accounts: [{ id: "3", marketplace: "MAGALU", label: "Loja Magalu" }] },
      { ...baseConnection, id: "unknown", name: "Marketplace desconhecido", accounts: [{ id: "4", marketplace: "OUTRO", label: "Outra loja" }] },
    ];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => String(input).includes("/overview")
      ? response(overview)
      : response({ items: connections })));
    render(<CustomerMcpSettings />);

    expect(await screen.findByText("Criada por Ana (titular)")).toBeTruthy();
    expect(screen.getByText("Criada por membro da equipe")).toBeTruthy();
    expect(screen.getByText("Criada pelo titular")).toBeTruthy();
    expect(screen.getByText("Expirada")).toBeTruthy();
    expect(screen.getByText("Revogada")).toBeTruthy();
    expect(screen.getAllByText(/Expira em Indisponível/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Último uso: Ainda não utilizada/).length).toBeGreaterThan(0);
    expect(screen.getByText("Loja Shopee (Shopee)")).toBeTruthy();
    expect(screen.getByText("Loja Amazon (Amazon)")).toBeTruthy();
    expect(screen.getByText("Loja Magalu (Magalu)")).toBeTruthy();
    expect(screen.getByText("Outra loja (OUTRO)")).toBeTruthy();
  });

  it("switches from team to own scope after creating a connection", async () => {
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    fireEvent.click(screen.getByRole("button", { name: "Equipe" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/mcp-connections?scope=team", { cache: "no-store" }));
    fireEvent.change(screen.getByLabelText("Nome da conexão"), { target: { value: "Nova conexão" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Loja principal/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Autorizo este cliente/ }));
    fireEvent.click(screen.getByRole("button", { name: "Criar conexão" }));

    expect(await screen.findByRole("heading", { name: "Conexão criada. Finalize no seu assistente" })).toBeTruthy();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/mcp-connections?scope=mine", { cache: "no-store" }));
  });

  it("allows returning to the own-connections scope from the team list", async () => {
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    fireEvent.click(screen.getByRole("button", { name: "Equipe" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/mcp-connections?scope=team", { cache: "no-store" }));
    fireEvent.click(screen.getByRole("button", { name: "Minhas conexões" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/mcp-connections?scope=mine", { cache: "no-store" }));
  });

  it("uses a safe fallback when create rejects without an Error object", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      if (String(input).includes("/overview")) return response(overview);
      if (init?.method === "POST") throw "untyped failure";
      return response({ items: [] });
    }));
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    fireEvent.change(screen.getByLabelText("Nome da conexão"), { target: { value: "Cliente" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Loja principal/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Autorizo este cliente/ }));
    fireEvent.click(screen.getByRole("button", { name: "Criar conexão" }));

    expect(await screen.findByText("Não foi possível criar a conexão.")).toBeTruthy();
  });

  it("copies the one-time secret and reports clipboard failures without persisting it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<CustomerMcpSettings />);
    await screen.findByText("Demonstrativo financeiro");
    fireEvent.change(screen.getByLabelText("Nome da conexão"), { target: { value: "Cliente" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Loja principal/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Autorizo este cliente/ }));
    fireEvent.click(screen.getByRole("button", { name: "Criar conexão" }));
    const token = await screen.findByLabelText("Token MCP, exibido uma vez") as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "Copiar token" }));
    expect(await screen.findByRole("button", { name: "Token copiado" })).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(token.value);
    fireEvent.focus(token);
    expect(token.selectionStart).toBe(0);
    expect(token.selectionEnd).toBe(token.value.length);
    expect(window.localStorage.getItem("mcp-token")).toBeNull();
    expect(window.sessionStorage.getItem("mcp-token")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Copiar comando" }));
    expect(await screen.findByRole("button", { name: "Comando copiado" })).toBeTruthy();
    expect(writeText).toHaveBeenLastCalledWith(
      "export ORBMETRICS_MCP_TOKEN='omcp_synthetic-secret'\n" +
      "codex mcp add orbmetrics --url 'https://mcp.example.test/mcp' --bearer-token-env-var ORBMETRICS_MCP_TOKEN",
    );

    fireEvent.click(screen.getByRole("button", { name: "Claude Code" }));
    expect(screen.getByRole("link", { name: "Abrir guia oficial do Claude Code" }).getAttribute("href")).toBe("https://code.claude.com/docs/en/mcp");
    fireEvent.click(screen.getByRole("button", { name: "Copiar comando" }));
    expect(writeText).toHaveBeenLastCalledWith(
      "claude mcp add --transport http --scope user orbmetrics 'https://mcp.example.test/mcp' " +
      "--header 'Authorization: Bearer omcp_synthetic-secret'",
    );

    writeText.mockRejectedValueOnce(new Error("clipboard denied"));
    fireEvent.click(screen.getByRole("button", { name: "Copiar token" }));
    expect(await screen.findByText("Não foi possível copiar. Selecione o token e copie manualmente.")).toBeTruthy();
  });

  it("does not allow a member to create when no read tool is permitted", async () => {
    mockUser.isMember = true;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => String(input).includes("/overview")
      ? response({ ...overview, isMember: true, canRevokeTeamConnections: false, tools: overview.tools.map((tool) => ({ ...tool, allowed: tool.requiredPermissions.length === 0 })) })
      : response({ items: [] })));
    render(<CustomerMcpSettings />);
    await screen.findByText("Seu perfil não tem permissão de leitura para criar conexões.");
    expect(screen.getAllByText("Sem permissão")).toHaveLength(9);
    expect((screen.getByRole("button", { name: "Criar conexão" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps team connections hidden from members and loads only their own scope", async () => {
    mockUser.isMember = true;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => String(input).includes("/overview")
      ? response({ ...overview, isMember: true, canRevokeTeamConnections: false })
      : response({ items: [] })));
    render(<CustomerMcpSettings />);
    await screen.findByText("Nenhuma conexão encontrada.");
    expect(screen.queryByRole("button", { name: "Equipe" })).toBeNull();
    expect(fetch).toHaveBeenCalledWith("/api/mcp-connections?scope=mine", { cache: "no-store" });
  });

  it("does not load management data during support access", async () => {
    mockUser.authPurpose = "support_access";
    render(<CustomerMcpSettings />);
    await screen.findByText("A gestão de conexões MCP não fica disponível durante o acesso de suporte.");
    expect(fetch).not.toHaveBeenCalled();
  });
});

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import AdminBillingPage from "@/app/admin/(panel)/billing/page";

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    id: "subscription-1",
    userId: "user-1",
    userName: "Ana Silva",
    userEmail: "ana@example.com",
    plan: "PRO",
    accessPlan: "PRO",
    termsVersion: "LEGACY",
    billingInterval: "MONTHLY",
    status: "CANCELED",
    trialStartedAt: "2026-01-01T00:00:00.000Z",
    trialEndsAt: "2026-01-16T00:00:00.000Z",
    accessEndsAt: null,
    hasAccessNow: false,
    productAccessAllowed: false,
    entitlementEndsAt: null,
    orderQuota: { limit: null, used: null, unavailable: false, blocked: false },
    daysOnPlan: 30,
    daysRemaining: 0,
    entitlementSource: null,
    manualAccess: null,
    affiliateCode: null,
    checkoutReference: null,
    caktoSubscriptionId: null,
    caktoCustomerEmail: null,
    caktoLastOrderId: null,
    paymentMethod: null,
    lastPaymentAt: null,
    canceledAt: "2026-02-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-02-01T00:00:00.000Z",
    ...overrides,
  };
}

function billingData(row = subscription()) {
  return {
    billingMode: "PAID",
    automation: { autoRefundEnabled: false, gatewayConfigured: false, refundGraceMinutes: 30 },
    summary: {
      totalSubscriptions: 1,
      entitledUsers: row.hasAccessNow ? 1 : 0,
      usersWithPayment: 0,
      subscriptionStatuses: { CANCELED: 1 },
      orphanStatuses: {},
    },
    subscriptions: [row],
    orphanPayments: [],
    page: 1,
    pageSize: 25,
    total: 1,
  };
}

function response(body: unknown, ok = true) {
  return Promise.resolve({ ok, json: async () => body });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Admin Billing | plano e diagnóstico Cakto", () => {
  it("exibe falha de carregamento e recupera a consulta com os filtros selecionados", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, json: async () => ({ message: "Falha no billing" }) })
      .mockImplementation(() => response(billingData(subscription({
        affiliateCode: "PARTNER", billingInterval: "MONTHLY",
        accessPlan: "START", entitlementSource: "CAKTO", hasAccessNow: true, productAccessAllowed: true,
        orderQuota: { limit: 200, used: 140, blocked: false, unavailable: false },
      }))));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);
    expect((await screen.findByRole("alert")).textContent).toBe("Falha no billing");
    fireEvent.click(screen.getByRole("button", { name: "Atualizar", exact: true }));
    expect(await screen.findByText("Afiliado PARTNER")).toBeDefined();
    expect(screen.getByText(/140 \/ 200 pedidos/)).toBeDefined();
    fireEvent.change(screen.getByLabelText("Status de cobrança"), { target: { value: "ACTIVE" } });
    fireEvent.change(screen.getByLabelText("Plano contratado"), { target: { value: "START" } });
    fireEvent.change(screen.getByLabelText("Periodicidade"), { target: { value: "MONTHLY" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("status=ACTIVE&plan=START&billingInterval=MONTHLY"), expect.anything(),
    ));
  });

  it("preserva centavos no valor do pagamento sem vínculo", async () => {
    const orphan = {
      id: "orphan-1", orderId: "order-1", eventType: "purchase_approved",
      amount: "9007199254740993.01", status: "AWAITING_RECONCILIATION",
    };
    vi.stubGlobal("fetch", vi.fn(() => response({
      ...billingData(),
      orphanPayments: [
        orphan,
        { ...orphan, id: "orphan-2", status: "MANUAL_REVIEW", amount: "Valor indisponível" },
        { ...orphan, id: "orphan-3", status: "REFUNDED", amount: null },
      ],
    })));
    render(<AdminBillingPage />);
    expect(await screen.findByText(/9\.007\.199\.254\.740\.993,01/)).toBeDefined();
    expect(screen.getByText("Valor indisponível")).toBeDefined();
  });

  it("mantém o filtro mais recente quando a resposta anterior chega atrasada", async () => {
    let finishPrevious: (body: Awaited<ReturnType<typeof response>>) => void = () => undefined;
    const fetchMock = vi.fn((url: string) =>
      url.includes("accessSource=FREE")
        ? response(billingData(subscription({ userName: "Conta Free" })))
        : new Promise<Awaited<ReturnType<typeof response>>>((resolve) => { finishPrevious = resolve; }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Origem do acesso"), { target: { value: "FREE" } });
    await screen.findByText("Conta Free");
    const previous = await response(billingData(subscription({ userName: "Resposta antiga" })));
    await act(async () => finishPrevious(previous));
    expect(screen.queryByText("Resposta antiga")).toBeNull();
  });

  it.each([
    [{ limit: 100, used: 101, blocked: true, unavailable: false }, /Cota excedida/],
    [{ limit: 100, used: null, blocked: false, unavailable: true }, /Medição de pedidos em preparo/],
  ])("mostra Free com direito ao plano e bloqueio de produto (%j)", async (orderQuota, explanation) => {
    const fetchMock = vi.fn(() => response(billingData(subscription({
      accessPlan: "FREE", termsVersion: "V2", status: "EXPIRED",
      entitlementSource: "FREE", hasAccessNow: true, orderQuota,
    }))));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);
    expect(await screen.findByText("Free", { exact: true })).toBeDefined();
    expect(screen.getByText("Termos v2")).toBeDefined();
    expect(screen.getByText("Produto bloqueado")).toBeDefined();
    expect(screen.getByText(explanation)).toBeDefined();
    expect(screen.getByText("Sem data de término")).toBeDefined();
    expect(screen.queryByText("Expirada", { selector: "span" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Origem do acesso"), { target: { value: "FREE" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("accessSource=FREE"), expect.anything()));
  });

  it("mostra o plano pago legado vigente sem cota mensal", async () => {
    vi.stubGlobal("fetch", vi.fn(() => response(billingData(subscription({
      accessPlan: "START", status: "CANCELED", entitlementSource: "CAKTO",
      hasAccessNow: true, productAccessAllowed: true, billingInterval: "ANNUAL",
      entitlementEndsAt: "2027-01-01T00:00:00.000Z",
    })))));
    render(<AdminBillingPage />);
    expect(await screen.findByText("Contrato legado")).toBeDefined();
    expect(screen.getByText("Produto liberado")).toBeDefined();
    expect(screen.getByText("Anual", { selector: "p" })).toBeDefined();
    expect(screen.getByText("Cancelada", { selector: "span" })).toBeDefined();
    expect(screen.getByText("Sem cota mensal")).toBeDefined();
    expect(screen.queryByText(/pedidos no mês/)).toBeNull();
  });

  it("exibe os dados disponíveis quando a API ainda está na versão anterior", async () => {
    vi.stubGlobal("fetch", vi.fn(() => response(billingData(subscription({
      hasAccessNow: true, accessPlan: undefined, termsVersion: undefined,
      orderQuota: undefined, entitlementEndsAt: undefined, productAccessAllowed: undefined,
    })))));
    render(<AdminBillingPage />);
    expect(await screen.findByText("Vigência indisponível")).toBeDefined();
    expect(screen.getByText("Produto liberado")).toBeDefined();
    expect(screen.getByText("Pro", { selector: "p" })).toBeDefined();
    expect(screen.queryByText("Sem cota mensal")).toBeNull();
  });

  it("abre eventos sob demanda, filtra por ID, pagina e permite retentar uma falha", async () => {
    const date = "2026-11-12T14:00:00.000Z";
    const incident = {
      id: "event-1", eventType: "purchase_approved", orderId: "order-1", subscriptionId: "sub-1",
      status: "failed", attempts: 2, nextAttemptAt: date, receivedAt: date, updatedAt: date,
      processedAt: null, diagnosis: "Cakto indisponível",
    };
    const fetchMock = vi.fn((input: string) => {
      if (!input.includes("/cakto/webhooks")) return response(billingData());
      const url = new URL(input, "http://localhost");
      if (url.searchParams.get("reference") === "order-1") return response({}, false);
      if (url.searchParams.get("page") === "2") return response({ page: 2, events: [], hasNextPage: false });
      return response({
        page: 1, hasNextPage: true, events: [
          incident,
          { ...incident, id: "event-2", eventType: null, status: "unknown", stalled: true, diagnosis: null, nextAttemptAt: null, orderId: null, subscriptionId: null, processedAt: date },
          { ...incident, id: "event-3", status: "unknown", diagnosis: null, nextAttemptAt: null },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);
    await screen.findByRole("button", { name: "Conceder acesso" });
    expect(fetchMock.mock.calls.every(([path]) => !path.includes("/cakto/webhooks"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Eventos da Cakto" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("Cakto indisponível")).toBeDefined();
    expect(dialog.getByText("Processamento atrasado")).toBeDefined();
    expect(dialog.getByText("Status desconhecido")).toBeDefined();
    expect(dialog.getByText(/Próxima tentativa em/)).toBeDefined();
    fireEvent.click(dialog.getAllByText("Referências do evento")[0]);
    expect(dialog.getByText("event-1")).toBeDefined();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("status=incidents&page=1"), expect.anything());
    fireEvent.click(dialog.getByRole("button", { name: "Próxima" }));
    expect(await dialog.findByText(/Nenhum evento encontrado/)).toBeDefined();
    fireEvent.click(dialog.getByRole("button", { name: "Anterior" }));
    await dialog.findByText("Cakto indisponível");
    fireEvent.change(dialog.getByLabelText("Status"), { target: { value: "all" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("status=all&page=1"), expect.anything()));
    fireEvent.change(dialog.getByLabelText("ID do evento, pedido ou assinatura"), { target: { value: "order-1" } });
    fireEvent.click(dialog.getByRole("button", { name: "Buscar" }));
    expect(await dialog.findByRole("alert")).toBeDefined();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("reference=order-1"), expect.anything());
    const calls = fetchMock.mock.calls.length;
    fireEvent.click(dialog.getByRole("button", { name: "Atualizar eventos" }));
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(calls + 1));
  });
});

describe("Admin Billing | cortesia", () => {
  it("concede acesso com preset e envia somente o contrato administrativo", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") return response({ active: true });
      return response(billingData());
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Conceder acesso" }));
    const drawer = await screen.findByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: "Scale" }));
    fireEvent.click(within(drawer).getByRole("button", { name: "90 dias" }));
    fireEvent.change(within(drawer).getByLabelText("Motivo"), {
      target: { value: "Parceria com criador de conteúdo" },
    });
    fireEvent.click(within(drawer).getByRole("button", { name: "Conceder acesso" }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
      expect(call).toBeDefined();
      const body = JSON.parse(String(call?.[1]?.body));
      expect(body.plan).toBe("SCALE");
      expect(body.mode).toBe("FIXED");
      expect(body.reason).toBe("Parceria com criador de conteúdo");
      expect(new Date(body.endsAt).getTime()).toBeGreaterThan(Date.now());
    });
    expect(await screen.findByText("Cortesia concedida.")).toBeDefined();
  });

  it("explica o bloqueio quando há recorrência Cakto ativa", async () => {
    vi.stubGlobal("fetch", vi.fn(() => response(billingData(subscription({
      status: "ACTIVE",
      caktoSubscriptionId: "cakto-sub-1",
      hasAccessNow: true,
      entitlementSource: "CAKTO",
    })))));
    render(<AdminBillingPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Conceder acesso" }));
    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByText(/Cancele-a antes de conceder uma cortesia/i)).toBeDefined();
    expect((within(drawer).getByRole("button", { name: "Conceder acesso" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("distingue recorrência em recuperação e envia o filtro de cortesia", async () => {
    const fetchMock = vi.fn(() => response(billingData(subscription({
      status: "PAST_DUE",
      caktoSubscriptionId: "cakto-sub-1",
    }))));
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);

    fireEvent.change(await screen.findByDisplayValue("Todas as origens"), {
      target: { value: "MANUAL" },
    });
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([input]) => String(input).includes("accessSource=MANUAL"))).toBe(true);
    });
    fireEvent.click(screen.getByRole("button", { name: "Conceder acesso" }));
    expect(await screen.findByText(/recorrência Cakto em recuperação/i)).toBeDefined();
  });

  it("mantém o drawer aberto e apresenta o erro de validação da API", async () => {
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "POST"
        ? response({ message: ["A data de término deve estar no futuro."] }, false)
        : response(billingData()),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Conceder acesso" }));
    const drawer = await screen.findByRole("dialog");
    fireEvent.change(within(drawer).getByLabelText("Motivo"), {
      target: { value: "Acesso autorizado" },
    });
    fireEvent.click(within(drawer).getByRole("button", { name: "Conceder acesso" }));

    expect((await within(drawer).findByRole("alert")).textContent).toContain(
      "A data de término deve estar no futuro.",
    );
    expect((within(drawer).getByRole("button", { name: "Conceder acesso" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("bloqueia as ações do drawer enquanto a concessão está sendo salva", async () => {
    let releaseMutation: (() => void) | undefined;
    const pendingMutation = new Promise<{ ok: boolean; json: () => Promise<unknown> }>((resolve) => {
      releaseMutation = () => resolve({ ok: true, json: async () => ({ active: true }) });
    });
    vi.stubGlobal("fetch", vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "POST" ? pendingMutation : response(billingData()),
    ));
    render(<AdminBillingPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Conceder acesso" }));
    const drawer = await screen.findByRole("dialog");
    fireEvent.change(within(drawer).getByLabelText("Motivo"), {
      target: { value: "Acesso autorizado" },
    });
    fireEvent.click(within(drawer).getByRole("button", { name: "Conceder acesso" }));

    await waitFor(() => {
      expect((within(drawer).getByRole("button", { name: "Conceder acesso" }) as HTMLButtonElement).disabled).toBe(true);
      expect((within(drawer).getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled).toBe(true);
    });
    await act(async () => releaseMutation?.());
    expect(await screen.findByText("Cortesia concedida.")).toBeDefined();
  });

  it("edita uma cortesia ativa como permanente", async () => {
    const row = subscription({
      plan: "START",
      hasAccessNow: true,
      entitlementSource: "MANUAL",
      manualAccess: {
        plan: "START",
        grantedAt: "2026-08-01T00:00:00.000Z",
        endsAt: "2030-01-01T00:00:00.000Z",
        permanent: false,
        reason: "Acordo inicial",
        active: true,
        revokedAt: null,
        revokeReason: null,
      },
    });
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "PATCH" ? response({ active: true }) : response(billingData(row)),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);

    expect((await screen.findAllByText("Cortesia")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Gerenciar cortesia" }));
    const drawer = await screen.findByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: "Permanente" }));
    fireEvent.change(within(drawer).getByLabelText("Motivo"), { target: { value: "Acordo renovado" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
      const body = JSON.parse(String(call?.[1]?.body));
      expect(body).toEqual({ plan: "START", mode: "PERMANENT", reason: "Acordo renovado" });
    });
  });

  it("exige confirmação e motivo para revogar", async () => {
    const row = subscription({
      hasAccessNow: true,
      entitlementSource: "MANUAL",
      manualAccess: {
        plan: "PRO", grantedAt: "2026-08-01T00:00:00.000Z", endsAt: null,
        permanent: true, reason: "Uso interno", active: true, revokedAt: null, revokeReason: null,
      },
    });
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "DELETE" ? response({ revoked: true }) : response(billingData(row)),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<AdminBillingPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Gerenciar cortesia" }));
    const drawer = await screen.findByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: "Revogar acesso" }));
    const confirm = within(drawer).getByRole("button", { name: "Confirmar revogação" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(drawer).getByLabelText("Motivo da revogação"), { target: { value: "Fim da parceria" } });
    fireEvent.click(confirm);

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([, init]) => init?.method === "DELETE");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ reason: "Fim da parceria" });
    });
  });
});

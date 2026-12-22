import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SubscriptionManagement,
  type SubscriptionManagementOverview,
} from "@/app/dashboard/subscription/_components/subscription-management";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    replace: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

function overview(
  overrides: Partial<SubscriptionManagementOverview> = {},
): SubscriptionManagementOverview {
  return {
    allowed: true,
    billingMode: "PAID",
    paidModeActivatedAt: "2026-07-01T12:00:00.000Z",
    plan: "PRO",
    accessPlan: "PRO",
    billingInterval: "MONTHLY",
    status: "ACTIVE",
    trialStartedAt: "2026-07-01T12:00:00.000Z",
    trialEndsAt: "2026-07-16T12:00:00.000Z",
    accessEndsAt: "2026-09-21T12:00:00.000Z",
    daysRemaining: 30,
    entitlementSource: "CAKTO",
    manualAccess: null,
    affiliateCode: null,
    paymentMethod: "credit_card",
    lastPaymentAt: "2026-08-21T12:00:00.000Z",
    canceledAt: null,
    checkoutConfiguredOptions: [
      { plan: "START", billingInterval: "MONTHLY" },
      { plan: "PRO", billingInterval: "MONTHLY" },
      { plan: "SCALE", billingInterval: "MONTHLY" },
    ],
    hasCaktoSubscription: true,
    providerManagementConfigured: true,
    providerSyncError: false,
    providerSubscription: {
      id: "cakto-sub-1",
      status: "active",
      amount: "99.00",
      paymentMethod: "credit_card",
      nextPaymentDate: "2026-09-21T12:00:00.000Z",
      paidPaymentsQuantity: 1,
      canceledAt: null,
    },
    billingCycles: [],
    timezone: "America/Sao_Paulo",
    isMember: false,
    ownerName: null,
    ...overrides,
  };
}

describe("SubscriptionManagement | método de pagamento", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("exibe valores decimais da Cakto preservando centavos no histórico", () => {
    const cycle = { cycleNumber: 1, dueDate: "2026-09-21T12:00:00.000Z", status: "paid", totalAttempts: 1, completedAt: null };
    render(<SubscriptionManagement initialOverview={overview({
      billingCycles: [
        { ...cycle, id: "cycle-1", amount: "9007199254740993.01" },
        { ...cycle, id: "cycle-2", cycleNumber: 2, amount: "invalid" },
      ],
    })} />);
    expect(screen.getByText(/9\.007\.199\.254\.740\.993,01/)).toBeDefined();
    expect(screen.getByRole("row", { name: /#2.*—/ })).toBeDefined();
  });

  it("mostra o método somente para leitura e orienta a criar nova assinatura", () => {
    render(<SubscriptionManagement initialOverview={overview()} />);

    expect(screen.getAllByText("Cartão de crédito").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Usar cartão" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Usar Pix Automático" })).toBeNull();
    expect(
      screen.getByText(/Para usar outro método de pagamento, cancele esta assinatura/i),
    ).not.toBeNull();
  });

  it.each([
    [null, "Permanente"],
    ["2030-01-01T00:00:00.000Z", /31 de dez. de 2029/],
  ])("apresenta cortesia sem cobrança e oculta ações Cakto (%s)", (endsAt, vigencia) => {
    render(
      <SubscriptionManagement
        initialOverview={overview({
          plan: "SCALE",
          entitlementSource: "MANUAL",
          providerSyncError: true,
          manualAccess: {
            plan: "SCALE",
            grantedAt: "2026-08-22T12:00:00.000Z",
            endsAt,
            permanent: endsAt === null,
          },
        })}
      />,
    );

    expect(screen.getAllByText("Cortesia OrbMetrics").length).toBeGreaterThan(0);
    expect(screen.getAllByText(vigencia).length).toBeGreaterThan(0);
    expect(screen.getByText(/não gera cobrança/i)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Cancelar assinatura" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Alterar para/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Pagar Scale/i })).toBeNull();
    expect(screen.queryByText(/Não foi possível sincronizar/i)).toBeNull();
  });

  it("preserva a apresentação do beta sem cortesia", () => {
    render(
      <SubscriptionManagement
        initialOverview={overview({
          billingMode: "BETA",
          status: "TRIALING",
          entitlementSource: null,
          manualAccess: null,
        })}
      />,
    );

    expect(screen.getAllByText("Beta aberto").length).toBeGreaterThan(0);
    expect(screen.getByText(/Plano e periodicidade escolhidos para o beta/i)).toBeDefined();
    expect(screen.queryByText("Cortesia OrbMetrics")).toBeNull();
  });

  it("mantém o aviso de sincronização para assinatura Cakto", () => {
    render(
      <SubscriptionManagement
        initialOverview={overview({ providerSyncError: true })}
      />,
    );

    expect(screen.getByText(/Não foi possível sincronizar os detalhes/i)).toBeDefined();
  });

  it("preserva a orientação de vigência ao cancelar uma assinatura ativa", async () => {
    const canceledOverview = overview({
      status: "CANCELED",
      canceledAt: "2026-08-22T12:00:00.000Z",
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: "CANCELED",
          accessEndsAt: "2026-09-21T12:00:00.000Z",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => canceledOverview,
      });
    vi.stubGlobal("fetch", fetchMock);

    render(<SubscriptionManagement initialOverview={overview()} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar assinatura" }));

    expect(screen.getAllByText("Cancelar renovação").length).toBeGreaterThan(1);
    expect(screen.getByText(/próximas cobranças na Cakto/i)).not.toBeNull();
    expect(screen.getByText(/período já pago/i)).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "Renovação cancelada. Seu acesso segue até o fim do período pago.",
      );
    });
  });

  it.each([
    ["Ana", /Somente Ana pode gerenciar plano/i],
    [null, /Somente o dono da conta pode gerenciar plano/i],
  ])("orienta o membro quando o dono é %s", (ownerName, message) => {
    render(
      <SubscriptionManagement
        initialOverview={overview({ isMember: true, ownerName })}
      />,
    );

    expect(screen.getByText(message)).not.toBeNull();
  });

  it("informa quando o cancelamento automático não está configurado", () => {
    render(
      <SubscriptionManagement
        initialOverview={overview({ providerManagementConfigured: false })}
      />,
    );

    expect(screen.getByText(/cancelamento automático ficará disponível/i)).not.toBeNull();
    expect(
      (screen.getByRole("button", {
        name: "Cancelar assinatura",
      }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("oferece cancelamento para assinatura em atraso", () => {
    render(
      <SubscriptionManagement
        initialOverview={overview({
          allowed: false,
          status: "PAST_DUE",
          accessEndsAt: "2026-08-20T12:00:00.000Z",
          providerSubscription: {
            ...overview().providerSubscription!,
            status: "past_due",
            nextPaymentDate: null,
          },
        })}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Cancelar assinatura" }),
    ).not.toBeNull();
    expect(screen.getAllByText(/cancele a assinatura atual/i).length).toBeGreaterThan(0);
  });

  it("libera o novo checkout depois de cancelar a assinatura em atraso", async () => {
    const canceledOverview = overview({
      allowed: false,
      status: "CANCELED",
      canceledAt: "2026-08-22T12:00:00.000Z",
      accessEndsAt: "2026-08-20T12:00:00.000Z",
      providerSubscription: {
        ...overview().providerSubscription!,
        status: "canceled",
        nextPaymentDate: null,
        canceledAt: "2026-08-22T12:00:00.000Z",
      },
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: "CANCELED",
          accessEndsAt: "2026-08-20T12:00:00.000Z",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => canceledOverview,
      });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SubscriptionManagement
        initialOverview={overview({
          allowed: false,
          status: "PAST_DUE",
          accessEndsAt: "2026-08-20T12:00:00.000Z",
        })}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar assinatura" }));
    expect(screen.getByRole("alertdialog")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelamento" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: /Pagar Pro/i })).not.toBeNull();
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/billing/cancel");
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/billing/me");
    expect(
      fetchMock.mock.calls.some(([url]) => url === "/api/billing/payment-method"),
    ).toBe(false);
  });
});

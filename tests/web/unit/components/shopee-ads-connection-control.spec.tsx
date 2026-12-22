import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ShopeeAdsConnectionControl,
  ShopeeAdsPreflightDrawer,
} from "@/app/dashboard/marketplaces/_components/marketplace-connections";
import type {
  MarketplaceAccountSummary,
  MarketplaceAdsConnectionUserStatus,
} from "@/lib/api/marketplace-resources";

afterEach(cleanup);

const ACCOUNT: MarketplaceAccountSummary = {
  id: "account-1",
  companyId: "company-1",
  marketplace: "SHOPEE",
  externalId: "shop-123",
  sellerName: "Loja Principal",
  isActive: true,
  billingSuspendedAt: null,
  syncStatus: "completed",
  syncProgress: 100,
  lastSyncAt: "2026-08-24T12:00:00.000Z",
  createdAt: "2026-08-01T12:00:00.000Z",
  tokenStatus: "healthy",
  taxRegime: "SIMPLES_NACIONAL",
  taxRatePercent: 4,
  taxConfigNotes: null,
  taxIrpjPercent: null,
  taxCsllPercent: null,
  taxPisPercent: null,
  taxCofinsPercent: null,
  taxIcmsPercent: null,
  taxIssPercent: null,
  taxConfiguredAt: "2026-08-01T13:00:00.000Z",
  actionRequiredReason: null,
  actionRequiredAt: null,
};

function status(
  patch: Partial<MarketplaceAdsConnectionUserStatus> = {},
): MarketplaceAdsConnectionUserStatus {
  return {
    marketplaceAccountId: ACCOUNT.id,
    connected: true,
    syncStatus: "READY",
    lastSyncAt: null,
    ...patch,
  };
}

function renderControl(
  adsStatus: MarketplaceAdsConnectionUserStatus | null | undefined,
  patch: Partial<React.ComponentProps<typeof ShopeeAdsConnectionControl>> = {},
) {
  const actions = {
    onConnect: vi.fn(),
    onDisconnect: vi.fn(),
    onRetryStatus: vi.fn(),
  };
  render(
    <ShopeeAdsConnectionControl
      account={ACCOUNT}
      status={adsStatus}
      loading={false}
      isSupportAccess={false}
      timezone="America/Sao_Paulo"
      {...actions}
      {...patch}
    />,
  );
  return actions;
}

describe("ShopeeAdsConnectionControl", () => {
  it("mantém o vínculo explícito com o código da loja", () => {
    const actions = renderControl(null);
    expect(screen.getByText(ACCOUNT.externalId)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Conectar Ads" }));
    expect(actions.onConnect).toHaveBeenCalledOnce();
  });

  it("expõe callback mismatch em alerta focável e permite nova tentativa", () => {
    renderControl(status(), {
      callbackReason: "SHOP_MISMATCH",
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(ACCOUNT.externalId);
    expect(alert.getAttribute("tabindex")).toBe("-1");
    expect(
      screen.getByRole("button", { name: "Tentar novamente" }),
    ).toBeTruthy();
  });

  it("localiza falha de status sem tratar a conexão como ausente", () => {
    const actions = renderControl(undefined, { statusError: true });
    expect(screen.queryByRole("button", { name: "Conectar Ads" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain(
      "conexão da loja continua disponível",
    );
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(actions.onRetryStatus).toHaveBeenCalledOnce();
  });

  it("remove controles de mutação no modo suporte", () => {
    renderControl(null, {
      isSupportAccess: true,
    });
    expect(screen.getByText("Status indisponível")).toBeTruthy();
    expect(screen.getByText(/não é consultado no modo suporte/i)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("apresenta reconexão e retomada como estados operacionais", () => {
    const { unmount } = render(
      <ShopeeAdsConnectionControl
        account={ACCOUNT}
        status={status({
          syncStatus: "RECONNECT_REQUIRED",
        })}
        loading={false}
        isSupportAccess={false}
        timezone="America/Sao_Paulo"
        onConnect={vi.fn()}
        onDisconnect={vi.fn()}
        onRetryStatus={vi.fn()}
      />,
    );
    expect(screen.getByText("Reconecte o Shopee Ads")).toBeTruthy();
    expect(screen.queryByText("Ativa")).toBeNull();
    unmount();

    renderControl(status({ syncStatus: "RETRYING" }));
    expect(screen.getByText("A importação será retomada")).toBeTruthy();
    expect(screen.queryByText("Ativa")).toBeNull();
  });

  it("reconecta pelo controle prioritário e mantém a desconexão no menu", () => {
    const reconnect = renderControl(
      status({ syncStatus: "RECONNECT_REQUIRED" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reconectar Ads" }));
    expect(reconnect.onConnect).toHaveBeenCalledOnce();
    cleanup();

    const connected = renderControl(
      status({
        syncStatus: "READY",
        lastSyncAt: "2026-08-29T12:00:00.000Z",
      }),
    );
    expect(screen.getByText(/Dados atualizados em/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Ações da conexão Shopee Ads/i }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Desconectar Ads" }));
    expect(connected.onDisconnect).toHaveBeenCalledOnce();
  });

  it("mostra importação inicial sem ações de validação", () => {
    renderControl(status({ syncStatus: "IMPORTING" }));
    expect(screen.getByText("Importando dados")).toBeTruthy();
    expect(screen.getByText(/últimos 7 dias/i)).toBeTruthy();
    expect(screen.queryByText(/permiss/i)).toBeNull();
  });

  it("bloqueia novo retry enquanto o status Ads está carregando", () => {
    renderControl(undefined, { statusError: true, loading: true });

    expect(
      (
        screen.getByRole("button", {
          name: "Tentar novamente",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("explica bloqueio da loja base e apresenta erro acionável localizado", () => {
    renderControl(null, {
      account: { ...ACCOUNT, billingSuspendedAt: "2026-08-29T12:00:00.000Z" },
      actionError: "Não foi possível iniciar a conexão",
    });

    expect(
      screen.getByText(/Ative e regularize a conexão da loja/i),
    ).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Não foi possível iniciar",
    );
    expect(screen.queryByRole("button", { name: "Conectar Ads" })).toBeNull();
  });

  it("usa o código como fallback quando a conta não possui nome", () => {
    renderControl(status(), {
      account: { ...ACCOUNT, sellerName: null },
      callbackReason: "SHOP_MISMATCH",
    });

    expect(screen.getByRole("alert").textContent).toContain(
      `Conta ${ACCOUNT.externalId}`,
    );
  });

  it("abre o preflight com o código da loja antes de continuar", () => {
    const onContinue = vi.fn();
    render(
      <ShopeeAdsPreflightDrawer
        open
        account={ACCOUNT}
        companyName="Empresa Principal"
        busy={false}
        error={null}
        onOpenChange={vi.fn()}
        onContinue={onContinue}
      />,
    );
    expect(screen.getByText("Código da loja")).toBeTruthy();
    expect(screen.getByText(/dados de contas diferentes/i)).toBeTruthy();
    expect(screen.getAllByText(ACCOUNT.externalId)).toHaveLength(2);
    fireEvent.click(
      screen.getByRole("button", { name: "Continuar para Shopee Ads" }),
    );
    expect(onContinue).toHaveBeenCalledOnce();
  });
});

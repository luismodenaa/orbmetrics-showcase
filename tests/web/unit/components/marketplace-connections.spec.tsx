import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { RefreshCw, Trash2 } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ConnectionDrawer,
  MARKETPLACES,
  MarketplaceConnectionsEmptyState,
  MarketplaceSection,
  filterAndSortMarketplaceAccounts,
  formatLastSync,
  getMarketplaceAccountPriority,
  parseConnectionCallback,
  requiresInitialTaxSetup,
  resolveAdsCallbackAccountId,
} from "@/app/dashboard/marketplaces/_components/marketplace-connections";
import type {
  MarketplaceAccountSummary,
  MarketplaceAdsConnectionUserStatus,
} from "@/lib/api/marketplace-resources";

afterEach(cleanup);

function account(
  id: string,
  patch: Partial<MarketplaceAccountSummary> = {},
): MarketplaceAccountSummary {
  return {
    id,
    companyId: "company-1",
    marketplace: "SHOPEE",
    externalId: `shop-${id}`,
    sellerName: id,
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
    ...patch,
  };
}

describe("organização das conexões", () => {
  it("ordena ação necessária, pendente, ativa e desconectada", () => {
    const rows = [
      account("active"),
      account("inactive", { isActive: false }),
      account("pending", {
        syncStatus: "syncing",
        syncProgress: 20,
      }),
      account("action", { tokenStatus: "invalid" }),
      account("billing", {
        isActive: false,
        billingSuspendedAt: "2026-08-20T12:00:00.000Z",
      }),
    ];

    expect(
      filterAndSortMarketplaceAccounts(rows, "", "").map((row) => row.id),
    ).toEqual(["action", "billing", "pending", "active", "inactive"]);
    expect(getMarketplaceAccountPriority(rows[1]!)).toBe("disconnected");
    expect(getMarketplaceAccountPriority(rows[4]!)).toBe("action-required");
  });

  it("filtra nome ou ID sem acento e respeita empresa", () => {
    const rows = [
      account("one", {
        sellerName: "Loja São José",
        companyId: "company-1",
      }),
      account("two", {
        sellerName: "Outra loja",
        externalId: "SHOP-987",
        companyId: "company-2",
      }),
    ];
    expect(filterAndSortMarketplaceAccounts(rows, "sao jose", "")).toEqual([
      rows[0],
    ]);
    expect(filterAndSortMarketplaceAccounts(rows, "987", "company-2")).toEqual([
      rows[1],
    ]);
    expect(filterAndSortMarketplaceAccounts(rows, "987", "company-1")).toEqual(
      [],
    );
  });

  it("classifica todos os motivos operacionais e desempata pelo nome ou código", () => {
    expect(
      getMarketplaceAccountPriority(
        account("reason", { actionRequiredReason: "RECONNECT_REQUIRED" }),
      ),
    ).toBe("action-required");
    expect(
      getMarketplaceAccountPriority(account("error", { syncStatus: "error" })),
    ).toBe("action-required");
    expect(
      getMarketplaceAccountPriority(
        account("tax", { lastSyncAt: null, taxConfiguredAt: null }),
      ),
    ).toBe("pending");
    expect(
      getMarketplaceAccountPriority(
        account("pending", { syncStatus: "pending" }),
      ),
    ).toBe("pending");
    expect(getMarketplaceAccountPriority(account("active"))).toBe("active");

    const noNames = [
      account("z", { sellerName: null, externalId: "seller-z" }),
      account("a", { sellerName: null, externalId: "seller-a" }),
    ];
    expect(
      filterAndSortMarketplaceAccounts(noNames, "", "").map(
        (row) => row.externalId,
      ),
    ).toEqual(["seller-a", "seller-z"]);
    expect(filterAndSortMarketplaceAccounts(noNames, "seller-z", "")).toEqual([
      noNames[0],
    ]);
  });

  it("exige configuração fiscal inicial somente para conta elegível", () => {
    const eligible = account("eligible", {
      lastSyncAt: null,
      taxConfiguredAt: null,
    });
    expect(requiresInitialTaxSetup(eligible)).toBe(true);
    expect(requiresInitialTaxSetup({ ...eligible, isActive: false })).toBe(
      false,
    );
    expect(
      requiresInitialTaxSetup({
        ...eligible,
        actionRequiredReason: "RECONNECT_REQUIRED",
      }),
    ).toBe(false);
    expect(
      requiresInitialTaxSetup({
        ...eligible,
        lastSyncAt: "2026-08-29T12:00:00.000Z",
      }),
    ).toBe(false);
    expect(
      requiresInitialTaxSetup({
        ...eligible,
        taxConfiguredAt: "2026-08-29T12:00:00.000Z",
      }),
    ).toBe(false);
  });

  it("formata ausência, data válida e timezone inválido sem quebrar a tela", () => {
    expect(formatLastSync(null, "America/Sao_Paulo")).toBe(
      "Ainda não sincronizada",
    );
    expect(
      formatLastSync("2026-08-29T12:00:00.000Z", "America/Sao_Paulo"),
    ).toContain("29/08/2026");
    expect(formatLastSync("invalid", "Timezone/Inexistente")).toBe(
      "Data indisponível",
    );
  });
});

describe("callback de conexão", () => {
  it("lê o contrato novo e mantém compatibilidade temporária", () => {
    const current = new URLSearchParams({
      connectionSurface: "ADS",
      connectionResult: "ERROR",
      connectionReason: "SHOP_MISMATCH",
      marketplace: "SHOPEE",
      marketplaceAccountId: "account-1",
    });
    expect(parseConnectionCallback(current)).toMatchObject({
      surface: "ADS",
      result: "ERROR",
      reason: "SHOP_MISMATCH",
      marketplaceAccountId: "account-1",
      legacy: false,
    });

    expect(
      parseConnectionCallback(
        new URLSearchParams({ setupTax: "account-2", connected: "1" }),
      ),
    ).toMatchObject({
      surface: "CORE",
      reason: "REQUIRES_TAX",
      marketplaceAccountId: "account-2",
      legacy: true,
    });
  });

  it("resolve uma única conexão Ads para o auto verify legado", () => {
    const callback = parseConnectionCallback(
      new URLSearchParams({ adsConnected: "1" }),
    );
    const rows = [account("account-1")];
    const statuses: MarketplaceAdsConnectionUserStatus[] = [
      {
        marketplaceAccountId: "account-1",
        connected: true,
        syncStatus: "IMPORTING",
        lastSyncAt: null,
      },
    ];
    expect(resolveAdsCallbackAccountId(callback, rows, statuses)).toBe(
      "account-1",
    );
  });

  it("cobre callbacks legados verdadeiros, falsos e inválidos", () => {
    expect(
      parseConnectionCallback(
        new URLSearchParams({ adsConnected: "true", marketplace: "SHOPEE" }),
      ),
    ).toMatchObject({ surface: "ADS", marketplace: "SHOPEE", legacy: true });
    expect(
      parseConnectionCallback(new URLSearchParams({ connected: "true" })),
    ).toMatchObject({ surface: "CORE", legacy: true });
    expect(
      parseConnectionCallback(
        new URLSearchParams({
          connectionSurface: "ADS",
          connectionResult: "SUCCESS",
          connectionReason: "CONNECTED",
        }),
      ),
    ).toMatchObject({ result: "SUCCESS", reason: "CONNECTED", legacy: false });
    expect(
      parseConnectionCallback(
        new URLSearchParams({
          connectionSurface: "INVALID",
          connectionResult: "SUCCESS",
          connectionReason: "CONNECTED",
          adsConnected: "0",
          connected: "false",
        }),
      ),
    ).toBeNull();
  });

  it("resolve o alvo Ads sem aceitar conta explícita ou status ambíguos", () => {
    const adsCallback = parseConnectionCallback(
      new URLSearchParams({ adsConnected: "1" }),
    );
    const coreCallback = parseConnectionCallback(
      new URLSearchParams({ connected: "1" }),
    );
    const first = account("first");
    const second = account("second");

    expect(resolveAdsCallbackAccountId(null, [first], [])).toBeNull();
    expect(resolveAdsCallbackAccountId(coreCallback, [first], [])).toBeNull();
    expect(
      resolveAdsCallbackAccountId(
        { ...adsCallback!, marketplaceAccountId: "missing" },
        [first],
        [],
      ),
    ).toBe(first.id);
    expect(
      resolveAdsCallbackAccountId(
        adsCallback,
        [first, second],
        [
          {
            marketplaceAccountId: first.id,
            connected: true,
            syncStatus: "READY",
            lastSyncAt: null,
          },
          {
            marketplaceAccountId: second.id,
            connected: true,
            syncStatus: "READY",
            lastSyncAt: null,
          },
        ],
      ),
    ).toBeNull();
    expect(
      resolveAdsCallbackAccountId(
        adsCallback,
        [first, { ...second, isActive: false }],
        [],
      ),
    ).toBe(first.id);
    expect(
      resolveAdsCallbackAccountId(
        { ...adsCallback!, marketplaceAccountId: first.id },
        [first, second],
        [],
      ),
    ).toBe(first.id);
  });
});

describe("ConnectionDrawer", () => {
  it("não preseleciona empresa quando o filtro está em Todas", () => {
    const onCompanyChange = vi.fn();
    render(
      <ConnectionDrawer
        open
        companies={[
          { id: "company-1", name: "Empresa A", marketplaceAccounts: [] },
          { id: "company-2", name: "Empresa B", marketplaceAccounts: [] },
        ]}
        companyId=""
        marketplace="MERCADO_LIVRE"
        busy={false}
        error={null}
        onCompanyChange={onCompanyChange}
        onMarketplaceChange={vi.fn()}
        onOpenChange={vi.fn()}
        onConnect={vi.fn()}
      />,
    );

    const select = screen.getByLabelText(/empresa \(obrigatória\)/i);
    expect((select as HTMLSelectElement).value).toBe("");
    expect(
      (
        screen.getByRole("button", {
          name: /continuar para mercado livre/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.change(select, { target: { value: "company-2" } });
    expect(onCompanyChange).toHaveBeenCalledWith("company-2");
  });
});

describe("superfície de conexões", () => {
  it("oferece uma única ação no estado inicial vazio", () => {
    const onConnect = vi.fn();
    render(
      <MarketplaceConnectionsEmptyState
        isSupportAccess={false}
        onConnect={onConnect}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Conectar primeira conta" }),
    );
    expect(onConnect).toHaveBeenCalledOnce();
  });

  it("permite iniciar a conexão pelo cabeçalho do marketplace", () => {
    const onAddAccount = vi.fn();
    render(
      <MarketplaceSection
        marketplace={MARKETPLACES[1]!}
        accounts={[account("account-1")]}
        companiesById={{ "company-1": "Empresa A" }}
        timezone="America/Sao_Paulo"
        isSupportAccess={false}
        accountBusyId={null}
        accountErrors={{}}
        actionsFor={() => []}
        renderAds={() => null}
        onAddAccount={onAddAccount}
        onValidateRequiredAction={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Adicionar conta" }));
    expect(onAddAccount).toHaveBeenCalledWith("SHOPEE");
  });

  it("mantém a ação operacional prioritária visível na linha da conta", () => {
    const onReconnect = vi.fn();
    render(
      <MarketplaceSection
        marketplace={MARKETPLACES[1]!}
        accounts={[account("account-1", { tokenStatus: "invalid" })]}
        companiesById={{ "company-1": "Empresa A" }}
        timezone="America/Sao_Paulo"
        isSupportAccess={false}
        accountBusyId={null}
        accountErrors={{}}
        actionsFor={() => [
          {
            label: "Reconectar conta",
            icon: RefreshCw,
            onSelect: onReconnect,
          },
          {
            label: "Excluir conta",
            icon: Trash2,
            onSelect: vi.fn(),
            tone: "danger",
          },
        ]}
        renderAds={() => null}
        onAddAccount={vi.fn()}
        onValidateRequiredAction={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /reconectar conta/i }));
    expect(onReconnect).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: /outras ações/i })).toBeTruthy();
  });

  it("renderiza estados operacionais, progresso, alertas e contas desconectadas", () => {
    const onValidate = vi.fn();
    const rows = [
      account("billing", {
        billingSuspendedAt: "2026-08-20T12:00:00.000Z",
      }),
      account("required", {
        actionRequiredReason: "SELLER_ACTION_REQUIRED",
      }),
      account("invalid", { tokenStatus: "invalid" }),
      account("tax", {
        lastSyncAt: null,
        taxConfiguredAt: null,
        taxRegime: null,
        taxRatePercent: null,
      }),
      account("syncing", { syncStatus: "syncing", syncProgress: 120 }),
      account("error", { syncStatus: "error" }),
      account("pending", { syncStatus: "pending" }),
      account("inactive", { isActive: false }),
    ];

    render(
      <MarketplaceSection
        marketplace={MARKETPLACES[1]!}
        accounts={rows}
        companiesById={{}}
        timezone="America/Sao_Paulo"
        isSupportAccess={false}
        accountBusyId="required"
        accountErrors={{ error: "Falha localizada" }}
        actionsFor={() => []}
        renderAds={(row) =>
          row.id === "syncing" ? <span>Conexão Ads filha</span> : null
        }
        onAddAccount={vi.fn()}
        onValidateRequiredAction={onValidate}
      />,
    );

    expect(screen.getByText("Acesso suspenso")).toBeTruthy();
    expect(screen.getByText("Ação necessária")).toBeTruthy();
    expect(screen.getByText("Reconexão necessária")).toBeTruthy();
    expect(screen.getByText("Fiscal pendente")).toBeTruthy();
    expect(screen.getByText("Sincronizando")).toBeTruthy();
    expect(screen.getByText("Erro de sincronização")).toBeTruthy();
    expect(screen.getAllByText("Pendente").length).toBeGreaterThan(0);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      "120",
    );
    expect(screen.getByText("Falha localizada").getAttribute("role")).toBe(
      "alert",
    );
    expect(screen.getByText("Conexão Ads filha")).toBeTruthy();
    expect(screen.getAllByText("Empresa").length).toBeGreaterThan(0);
    expect(screen.getByText("Contas desconectadas (1)")).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: /já finalizei, validar/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  it("mantém a superfície somente leitura sem ações de mutação", () => {
    render(
      <MarketplaceSection
        marketplace={MARKETPLACES[0]!}
        accounts={[account("support", { marketplace: "MERCADO_LIVRE" })]}
        companiesById={{ "company-1": "Empresa A" }}
        timezone="America/Sao_Paulo"
        isSupportAccess
        accountBusyId={null}
        accountErrors={{}}
        actionsFor={() => [
          { label: "Excluir", icon: Trash2, onSelect: vi.fn(), tone: "danger" },
        ]}
        renderAds={() => null}
        onAddAccount={vi.fn()}
        onValidateRequiredAction={vi.fn()}
      />,
    );

    expect(screen.getByText("Somente leitura")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Adicionar conta" }),
    ).toBeNull();
  });
});

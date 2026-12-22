import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ShippingCostChangeEvent } from "@/lib/types/shipping-cost-monitoring";

let authPurpose: "user_access" | "support_access" = "user_access";
let searchQuery = "";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(searchQuery),
}));
vi.mock("@/store/auth.store", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ user: { id: "user-1", isMember: false, authPurpose } }),
}));
vi.mock("@/lib/permissions", () => ({ userHasScreenPermission: () => true }));
vi.mock(
  "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-filters",
  () => ({
    ShippingCostMonitoringFiltersBar: () => <div>Filtro de escopo</div>,
    ShippingCostEventFilters: () => <div>Filtros da lista</div>,
  }),
);
vi.mock(
  "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-kpis",
  () => ({
    ShippingCostMonitoringKpis: ({
      summary,
    }: {
      summary?: { monitoredCount: number };
    }) => <div>Resumo {summary?.monitoredCount ?? "carregando"}</div>,
  }),
);
vi.mock(
  "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-chart",
  () => ({
    ShippingCostMonitoringChart: ({
      summary,
      onRetry,
    }: {
      summary?: { history?: unknown[] } | null;
      onRetry: () => void;
    }) => (
      <div>
        Histórico {summary?.history?.length ?? "carregando"}
        <button type="button" onClick={onRetry}>
          Recarregar histórico
        </button>
      </div>
    ),
  }),
);
vi.mock(
  "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-list",
  () => ({
    ShippingCostMonitoringList: ({
      items,
      onOpen,
    }: {
      items: ShippingCostChangeEvent[];
      onOpen: (event: ShippingCostChangeEvent) => void;
    }) => (
      <button type="button" onClick={() => items[0] && onOpen(items[0])}>
        Abrir alteração
      </button>
    ),
  }),
);
vi.mock(
  "@/app/dashboard/gestao/fretes/_components/shipping-cost-event-drawer",
  () => ({
    ShippingCostEventDrawer: ({ canWrite }: { canWrite: boolean }) => (
      <div>Drawer {canWrite ? "editável" : "somente leitura"}</div>
    ),
  }),
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  authPurpose = "user_access";
  searchQuery = "";
});

const ITEM: ShippingCostChangeEvent = {
  id: "event-1",
  marketplace: "MERCADO_LIVRE",
  marketplaceAccountId: "account-1",
  externalItemId: "MLB1",
  itemTitle: "Produto",
  systemStatus: "SUSPECTED",
  reviewStatus: "PENDING",
  detectedAt: "2026-09-11T12:00:00.000Z",
  previousCostCents: 100,
  currentCostCents: 120,
  differenceCents: 20,
  estimatedMonthlyImpactCents: 200,
  causeHint: "UNKNOWN",
  evidenceCount: 1,
};

function responses() {
  return vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ items: [ITEM], page: 1, pageSize: 25, total: 1 }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        monitoredCount: 47,
        confirmedIncreases: 0,
        confirmedDecreases: 0,
        suspectedCount: 1,
        estimatedMonthlyImpactCents: 0,
        history: [
          {
            date: "2026-09-11",
            confirmedIncreases: 0,
            confirmedDecreases: 0,
            suspectedCount: 1,
          },
        ],
      }),
    });
}

describe("ShippingCostMonitoringPage", () => {
  it("organiza histórico e filtros da lista com os dados completos do resumo", async () => {
    vi.stubGlobal("fetch", responses());
    const Page = (await import("@/app/dashboard/gestao/fretes/page")).default;
    render(<Page />);

    expect(screen.getByText(/mudanças detectadas no custo real/i)).toBeTruthy();
    expect(await screen.findByText("Resumo 47")).toBeTruthy();
    expect(screen.getByText("Histórico 1")).toBeTruthy();
    expect(screen.getByText("Filtros da lista")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Recarregar histórico" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Abrir alteração" }));
    expect(screen.getByText("Drawer editável")).toBeTruthy();
  });

  it("não oferece escrita no drawer durante acesso de suporte", async () => {
    authPurpose = "support_access";
    vi.stubGlobal("fetch", responses());
    const Page = (await import("@/app/dashboard/gestao/fretes/page")).default;
    render(<Page />);
    await screen.findByText("Resumo 47");
    fireEvent.click(screen.getByRole("button", { name: "Abrir alteração" }));
    await waitFor(() =>
      expect(screen.getByText("Drawer somente leitura")).toBeTruthy(),
    );
  });

  it("mostra o estado compatível quando o marketplace não oferece monitoramento", async () => {
    searchQuery = "marketplace=SHOPEE";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const Page = (await import("@/app/dashboard/gestao/fretes/page")).default;
    render(<Page />);
    expect(
      await screen.findByText("Monitoramento ainda não disponível"),
    ).toBeTruthy();
    expect(screen.queryByText("Filtros da lista")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

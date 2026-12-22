import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DiagnosticsContent, type DiagnosticsResult } from "@/app/dashboard/vendas/analise/diagnostico/_components/diagnostics-content";

const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/dashboard/vendas/analise/diagnostico",
  useSearchParams: () => search,
}));
vi.mock("@/app/dashboard/_components/global-filter-bar", () => ({ GlobalFilterBar: ({ onPeriodChange, onCustomRangeApply, onScopeChange, scopeAllowedMarketplaces, datePresets, getPresetRange }: {
  onPeriodChange: (value: "7d") => void;
  onCustomRangeApply: (from: string, to: string) => void;
  onScopeChange: (id: string, marketplace: string, company: string) => void;
  scopeAllowedMarketplaces: string[];
  datePresets: Array<{ value: string }>;
  getPresetRange: (period: "7d") => { dateFrom: string; dateTo: string };
}) => <div><span>Escopo: {scopeAllowedMarketplaces.join(",")}</span><span>Atalhos: {datePresets.map(({ value }) => value).join(",")}</span><span>Data do seletor: {getPresetRange("7d").dateTo}</span><button onClick={() => onPeriodChange("7d")}>Sete dias</button><button onClick={() => onCustomRangeApply("2026-10-01", "2026-10-07")}>Personalizado</button><button onClick={() => onScopeChange("account-2", "MERCADO_LIVRE", "company-2")}>Conta 2</button></div> }));
vi.mock("@/app/dashboard/_components/dashboard-filter-select", () => ({ DashboardFilterSelect: ({ onChange, options }: { onChange: (value: string) => void; options: Array<{ label: string; value: string }> }) => <div>{options.map((option) => <button key={option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}</div> }));
vi.mock("@/app/dashboard/_components/product-thumbnail", () => ({ ProductThumbnail: () => <span>Imagem do produto</span> }));
vi.mock("@/app/dashboard/_components/dashboard-pagination", () => ({ DashboardPagination: ({ onPage }: { onPage: (value: number) => void }) => <div><button onClick={() => onPage(2)}>Próxima página</button><button onClick={() => onPage(1)}>Primeira página</button></div> }));

afterEach(() => { cleanup(); push.mockClear(); search = new URLSearchParams(); });
const result: DiagnosticsResult = {
  items: [{ marketplaceAccountId: "account-1", externalId: "MLB-1", title: "Luminária de teste", thumbnail: null, availableQty: 2, permalink: "https://www.mercadolivre.com.br/MLB-1", kind: "low_conversion", visits: 300, soldQty: 2, ordersCount: 1, ordersPerVisitPercent: 0.33, unitsPerVisitPercent: 0.67, measuredDays: 7, coverageDays: 7, analysisDateFrom: "2026-10-05" }],
  total: 26, page: 1, totalPages: 2, dateFrom: "2026-10-05", dateTo: "2026-10-11", analysisDateTo: "2026-10-11", includesToday: false, measuredAt: null, benchmarkRequired: true,
  consolidatedThrough: "2026-10-11", withSalesCount: 1,
  counts: { visits_without_sales: 0, zero_visits_zero_sales: 0, low_conversion: 1, low_traffic_high_conversion: 0, insufficient_data: 0, out_of_stock: 0, no_issue: 0 },
};

describe("DiagnosticsContent", () => {
  it("explica as duas taxas, a cobertura e o benchmark no resultado", () => {
    render(<DiagnosticsContent result={result} />);
    expect(screen.getByText("Luminária de teste")).toBeTruthy();
    expect(screen.getByText("0,3%")).toBeTruthy();
    expect(screen.getByText("0,7%")).toBeTruthy();
    expect(screen.getByText(/Pedidos por visita considera cada pedido uma vez/)).toBeTruthy();
    expect(screen.getByText(/Unidades por visita considera todos os itens vendidos/)).toBeTruthy();
    expect(screen.getByText(/O diagnóstico considera visitas até 11\/10\/2026/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Poucas visitas e alta conversão (0)" })).toBeTruthy();
    expect(screen.getByText("Atalhos: 7d,14d,30d")).toBeTruthy();
    expect(screen.getByText("Data do seletor: 2026-10-11")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Ver anúncio/ }).getAttribute("rel")).toBe("noopener noreferrer");
  });
  it("atualiza período, escopo, diagnóstico e página na URL", () => {
    search = new URLSearchParams("period=30d&page=3&diagnostic=visits_without_sales");
    render(<DiagnosticsContent result={result} />);
    fireEvent.click(screen.getByRole("button", { name: "Sete dias" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("period=7d");
    expect(push.mock.calls.at(-1)?.[0]).not.toContain("page=3");
    fireEvent.click(screen.getByRole("button", { name: "Personalizado" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("dateFrom=2026-10-01");
    fireEvent.click(screen.getByRole("button", { name: "Conta 2" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("marketplaceAccountId=account-2");
    fireEvent.click(screen.getByRole("button", { name: "Baixa conversão (1)" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("diagnostic=low_conversion");
    fireEvent.click(screen.getByRole("button", { name: "Todos os diagnósticos" }));
    expect(push.mock.calls.at(-1)?.[0]).not.toContain("diagnostic=");
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("page=2");
    fireEvent.click(screen.getByRole("button", { name: "Primeira página" }));
    expect(push.mock.calls.at(-1)?.[0]).not.toContain("page=");
  });

  it("busca pelo título, preserva os demais filtros e volta à primeira página", () => {
    search = new URLSearchParams("search=Antigo&marketplaceAccountId=account-1&page=3&diagnostic=with_sales&period=7d");
    const { rerender } = render(<DiagnosticsContent result={result} />);
    const field = screen.getByRole("textbox", { name: "Título do anúncio" }) as HTMLInputElement;
    expect(field.value).toBe("Antigo");
    fireEvent.change(field, { target: { value: "  Café & filtro  " } });
    fireEvent.submit(screen.getByRole("search", { name: "Buscar anúncios" }));
    const url = new URL(push.mock.calls.at(-1)?.[0], "http://local.test");
    expect(url.searchParams.get("search")).toBe("Café & filtro");
    expect(url.searchParams.get("marketplaceAccountId")).toBe("account-1");
    expect(url.searchParams.get("diagnostic")).toBe("with_sales");
    expect(url.searchParams.get("period")).toBe("7d");
    expect(url.searchParams.has("page")).toBe(false);
    search = new URLSearchParams("search=Anterior");
    rerender(<DiagnosticsContent result={result} />);
    expect(field.value).toBe("Anterior");
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
    expect(push.mock.calls.at(-1)?.[0]).toBe("/dashboard/vendas/analise/diagnostico");
  });

  it("distingue falta de amostra de nenhum resultado e apresenta a referência da categoria", () => {
    search = new URLSearchParams("diagnostic=low_traffic_high_conversion&search=Luminária");
    const empty = { ...result, total: 0, items: [] };
    const { rerender } = render(<DiagnosticsContent result={empty} />);
    expect(screen.getByText("Amostra insuficiente para comparar")).toBeTruthy();
    rerender(<DiagnosticsContent result={{ ...empty, benchmarkRequired: false }} />);
    expect(screen.getByText("Nenhum anúncio neste filtro")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca por título" }));
    expect(push.mock.calls.at(-1)?.[0]).not.toContain("search=");
    const opportunity = {
      ...result.items[0]!, kind: "low_traffic_high_conversion" as const,
      benchmark: { maximumVisits: 48, conversionPercentile: 4.5 },
    };
    rerender(<DiagnosticsContent result={{ ...result, items: [opportunity], benchmarkRequired: false }} />);
    expect(screen.getByText(/até 48 visitas e acima de 4,5%/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Com vendas (1)" }));
    expect(push.mock.calls.at(-1)?.[0]).toContain("diagnostic=with_sales");
  });
  it("mostra vazio e erro", () => {
    const { rerender } = render(<DiagnosticsContent result={{ ...result, items: [], total: 0, includesToday: true }} />);
    expect(screen.getByText("Nenhum anúncio neste filtro")).toBeTruthy();
    expect(screen.getByText(/O diagnóstico considera visitas até 11\/10\/2026/)).toBeTruthy();
    expect(screen.queryByText(/Dias mais recentes ainda não estão consolidados/)).toBeNull();
    rerender(<DiagnosticsContent result={{ ...result, dateTo: "2026-10-13" }} />);
    expect(screen.getByText(/Dias mais recentes ainda não estão consolidados/)).toBeTruthy();
    rerender(<DiagnosticsContent result={null} error />);
    expect(screen.getByRole("alert")).toBeTruthy();
  });
  it("mantém taxas indisponíveis sem cobertura", () => {
    const incomplete = { ...result.items[0]!, permalink: null, kind: "insufficient_data" as const, visits: null, ordersCount: null, ordersPerVisitPercent: null, unitsPerVisitPercent: null, measuredDays: 0 };
    render(<DiagnosticsContent result={{ ...result, items: [incomplete] }} />);
    expect(screen.getAllByText("—").length).toBe(4);
    expect(screen.getByText(/precisa de dados completos de visitas e pedidos/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Ver anúncio/ })).toBeNull();
  });
  it("omite zeros de pedidos e unidades quando os dados são insuficientes", () => {
    const incomplete = { ...result.items[0]!, ordersCount: 0, soldQty: 0, kind: "insufficient_data" as const, ordersPerVisitPercent: null, unitsPerVisitPercent: null };
    render(<DiagnosticsContent result={{ ...result, items: [incomplete] }} />);
    expect(screen.getAllByText("—")).toHaveLength(3);
    expect(screen.queryByText(/unidade\(s\) vendida\(s\)/)).toBeNull();
  });
  it("mostra visitas medidas e unidades vendidas com cobertura parcial, mantendo as taxas indisponíveis", () => {
    const partial = { ...result.items[0]!, kind: "insufficient_data" as const, visits: null, measuredVisits: 42, measuredDays: 2, ordersPerVisitPercent: null, unitsPerVisitPercent: null };
    render(<DiagnosticsContent result={{ ...result, items: [partial] }} />);
    expect(screen.getByText("Visitas (parcial)")).toBeTruthy();
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.getByText(/2 de 7 dias com visitas coletadas.*2 unidade\(s\) vendida\(s\) no período analisado/)).toBeTruthy();
    expect(screen.getAllByText("—")).toHaveLength(2);
  });
  it("explica quando o período ainda não tem dias consolidados", () => {
    render(<DiagnosticsContent result={{ ...result, analysisDateTo: null, items: [{ ...result.items[0]!, kind: "insufficient_data", coverageDays: 0, measuredDays: 0 }] }} />);
    expect(screen.getByText(/Este período ainda não tem visitas consolidadas/)).toBeTruthy();
    expect(screen.getByText(/Sem dias consolidados neste período/)).toBeTruthy();
    expect(screen.queryByText(/unidade\(s\) vendida\(s\)/)).toBeNull();
  });
  it("mostra o início efetivo quando a conta começou a coletar dentro do período", () => {
    render(<DiagnosticsContent result={{ ...result, items: [{ ...result.items[0]!, analysisDateFrom: "2026-10-08", coverageDays: 4, measuredDays: 4 }] }} />);
    expect(screen.getByText(/4 de 4 dias com visitas coletadas desde 08\/10\/2026/)).toBeTruthy();
    expect(screen.getByText(/Cada conta é analisada desde o início da coleta por anúncio/)).toBeTruthy();
  });
  it("explica quando a coleta começou após o período analisável", () => {
    render(<DiagnosticsContent result={{ ...result, items: [{ ...result.items[0]!, kind: "insufficient_data", analysisDateFrom: "2026-10-12", coverageDays: 0, measuredDays: 0 }] }} />);
    expect(screen.getByText(/Coleta desta conta começou em 12\/10\/2026, após o período analisável/)).toBeTruthy();
  });
});

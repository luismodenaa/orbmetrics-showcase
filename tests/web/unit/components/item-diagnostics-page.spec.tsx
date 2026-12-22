import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const token = vi.fn(async () => "test-token");
vi.mock("@/app/dashboard/vendas/analise/_lib/sales-analysis-fetch", () => ({
  getOrbmetricsToken: () => token(),
  readSalesAnalysisParam: (params: Record<string, string | string[] | undefined>, key: string) => Array.isArray(params[key]) ? params[key]?.[0] : params[key],
}));
vi.mock("@/app/dashboard/_components/page-header", () => ({ PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> }));
vi.mock("@/app/dashboard/vendas/analise/diagnostico/_components/diagnostics-content", () => ({ DiagnosticsContent: ({ result, error }: { result: { total: number } | null; error: boolean }) => <div>{error ? "Erro no diagnóstico" : `Resultado ${result?.total}`}</div> }));

import DiagnosticsPage from "@/app/dashboard/vendas/analise/diagnostico/page";

beforeEach(() => vi.stubEnv("BACKEND_URL", "http://api.example.test"));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); token.mockClear(); });

describe("página de diagnóstico de anúncios", () => {
  it("encaminha escopo ML implícito, filtro e intervalo personalizado para API", async () => {
    const fetcher = vi.fn(async () => ({ ok: true, json: async () => ({ total: 3 }) }));
    vi.stubGlobal("fetch", fetcher);
    render(await DiagnosticsPage({ searchParams: Promise.resolve({ companyId: "company-1", marketplaceAccountId: "account-1", dateFrom: "2026-10-01", dateTo: "2026-10-07", diagnostic: "low_conversion", search: "Café & leite", page: "2" }) }));
    expect(screen.getByText("Resultado 3")).toBeTruthy();
    const url = new URL(fetcher.mock.calls[0]![0], "http://localhost");
    expect(url.pathname).toBe("/items/diagnostics");
    expect(url.searchParams.get("marketplaceAccountId")).toBe("account-1");
    expect(url.searchParams.get("diagnostic")).toBe("low_conversion");
    expect(url.searchParams.get("search")).toBe("Café & leite");
    expect(url.searchParams.get("dateFrom")).toBe("2026-10-01");
    expect(url.searchParams.has("period")).toBe(false);
    expect(fetcher.mock.calls[0]![1].headers.Authorization).toBe("Bearer test-token");
  });
  it("usa período padrão e mostra erro HTTP", async () => {
    const fetcher = vi.fn(async () => ({ ok: false }));
    vi.stubGlobal("fetch", fetcher);
    render(await DiagnosticsPage({ searchParams: Promise.resolve({ dateFrom: "2026-10-01", period: "7d" }) }));
    expect(screen.getByText("Erro no diagnóstico")).toBeTruthy();
    const url = new URL(fetcher.mock.calls[0]![0], "http://localhost");
    expect(url.searchParams.get("period")).toBe("7d");
    expect(url.searchParams.has("dateFrom")).toBe(false);
  });
  it("mostra erro de transporte sem esconder a falha", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    render(await DiagnosticsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("Erro no diagnóstico")).toBeTruthy();
  });
});

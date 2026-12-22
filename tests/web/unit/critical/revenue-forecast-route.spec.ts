import { describe, expect, it, vi } from "vitest";
import { fetchRevenueForecast } from "../../../../apps/web/app/dashboard/_lib/dashboard-server-data";
import { getDashboardRouteAccess } from "../../../../apps/web/lib/permissions";
import { DASHBOARD_NAV } from "../../../../apps/web/app/dashboard/_config/dashboard-nav";

describe("revenue forecast route", () => {
  it("usa o escopo padrão sem expor um período de média na URL", async () => {
    const previousBackendUrl = process.env.BACKEND_URL;
    process.env.BACKEND_URL = "https://api.example.test";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, json: async () => ({ status: "ready" }) } as Response);
    try {
      await fetchRevenueForecast("test-token", {
        companyId: "company-1", marketplace: "SHOPEE", marketplaceAccountId: "account-1",
      });
      const [requestUrl, requestInit] = fetchMock.mock.calls[0];
      const url = new URL(String(requestUrl));
      expect(url.pathname).toBe("/dashboard/revenue-forecast");
      expect(Object.fromEntries(url.searchParams)).toEqual({
        companyId: "company-1",
        marketplace: "SHOPEE", marketplaceAccountId: "account-1",
      });
      expect(requestInit).toMatchObject({ cache: "no-store" });
    } finally {
      fetchMock.mockRestore();
      process.env.BACKEND_URL = previousBackendUrl;
    }
  });

  it("registra a aba ao lado de Desempenho com a mesma permissão", () => {
    const overview = DASHBOARD_NAV.find((module) => module.id === "overview");
    expect(overview?.items.map((item) => item.label)).toEqual(["Resumo", "Desempenho", "Previsão"]);
    expect(overview?.items[2].permissionKey).toBe("dashboard.overview");
    expect(getDashboardRouteAccess("/dashboard/previsao")).toEqual(getDashboardRouteAccess("/dashboard/desempenho"));
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchDashboardSalesByState } from "@/app/dashboard/_lib/dashboard-server-data";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("fetchDashboardSalesByState", () => {
  it("envia os filtros e o token para o endpoint geográfico", async () => {
    vi.stubEnv("BACKEND_URL", "https://api.orbmetrics.test");
    const payload = {
      states: [{ stateCode: "SP", revenue: 100, orders: 2, totalUnits: 3 }],
      totals: { revenue: 100, orders: 2, totalUnits: 3 },
      unidentifiedOrders: [{ marketplace: "SHOPEE", orders: 4 }],
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => payload,
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchDashboardSalesByState("secret", {
        period: "30d",
        dateFrom: "2026-09-01",
        dateTo: "2026-09-16",
        companyId: "company-1",
        marketplace: "SHOPEE",
        marketplaceAccountId: "account-1",
      }),
    ).resolves.toEqual(payload);

    const [url, options] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://api.orbmetrics.test/dashboard/sales-by-state?dateFrom=2026-09-01&dateTo=2026-09-16&companyId=company-1&marketplace=SHOPEE&marketplaceAccountId=account-1",
    );
    expect(options).toEqual({
      headers: { Authorization: "Bearer secret" },
      cache: "no-store",
    });
  });
});

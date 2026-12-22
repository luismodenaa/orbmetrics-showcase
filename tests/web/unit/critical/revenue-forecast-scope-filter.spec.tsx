import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(), replace: vi.fn(), persist: vi.fn(), event: vi.fn(), group: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  usePathname: () => "/dashboard/previsao",
  useSearchParams: () => new URLSearchParams("period=30d&dateFrom=2026-09-01&dateTo=2026-09-30&companyId=old"),
}));
vi.mock("@/app/dashboard/_hooks/use-persisted-date-search-params", () => ({
  usePersistedDateSearchParams: mocks.persist,
}));
vi.mock("@/lib/analytics-vendors", () => ({ capturePosthogEvent: mocks.event }));
vi.mock("@/lib/posthog-client", () => ({ setMarketplaceGroup: mocks.group }));

import { useDashboardFilters } from "../../../../apps/web/app/dashboard/_hooks/use-dashboard-filters";

describe("filtros de escopo da previsão", () => {
  it("não restaura nem mantém períodos ocultos ao trocar de conta", () => {
    const { result } = renderHook(() => useDashboardFilters({ persistDateFilter: false }));
    expect(mocks.persist).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));
    act(() => result.current.setScope("account-1", "SHOPEE", "company-1"));
    const url = new URL(mocks.push.mock.lastCall?.[0], "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      companyId: "company-1", marketplace: "SHOPEE", marketplaceAccountId: "account-1",
    });
  });
});

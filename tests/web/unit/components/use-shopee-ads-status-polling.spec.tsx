import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useShopeeAdsStatusPolling } from "@/app/dashboard/marketplaces/_hooks/use-shopee-ads-status-polling";

describe("useShopeeAdsStatusPolling", () => {
  let visibility = "visible";
  let originalVisibility: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    originalVisibility = Object.getOwnPropertyDescriptor(
      document,
      "visibilityState",
    );
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => visibility,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalVisibility) {
      Object.defineProperty(
        document,
        "visibilityState",
        originalVisibility,
      );
    } else {
      Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("atualiza somente enquanto habilitado e com a página visível", () => {
    const onRefresh = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ enabled }) =>
        useShopeeAdsStatusPolling({ enabled, onRefresh, intervalMs: 1_000 }),
      { initialProps: { enabled: true } },
    );

    act(() => vi.advanceTimersByTime(1_000));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    visibility = "hidden";
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(2_000);
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);

    visibility = "visible";
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(onRefresh).toHaveBeenCalledTimes(2);

    rerender({ enabled: false });
    act(() => vi.advanceTimersByTime(2_000));
    expect(onRefresh).toHaveBeenCalledTimes(2);

    unmount();
  });
});

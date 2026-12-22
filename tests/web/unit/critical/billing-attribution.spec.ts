import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAffiliateCode,
  persistAffiliateCode,
} from "../../../../apps/web/lib/billing-attribution";

const NOW_MS = Date.parse("2026-07-18T21:00:00.000Z");
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function createLocalStorage(): Storage {
  const values = new Map<string, string>();

  return {
    get length() {
      return values.size;
    },
    clear() {
      values.clear();
    },
    getItem(key) {
      return values.get(key) ?? null;
    },
    key(index) {
      return Array.from(values.keys())[index] ?? null;
    },
    removeItem(key) {
      values.delete(key);
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

function installWindow(): void {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: createLocalStorage() },
  });
}

describe("atribuição de afiliado", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, "window");
  });

  it("mantém o código por 30 dias e o remove no vencimento", () => {
    let currentTime = NOW_MS;
    vi.spyOn(Date, "now").mockImplementation(() => currentTime);
    installWindow();

    persistAffiliateCode(" parceiro10 ");

    expect(getAffiliateCode()).toBe("PARCEIRO10");

    currentTime += THIRTY_DAYS_MS - 1;
    expect(getAffiliateCode()).toBe("PARCEIRO10");

    currentTime += 1;
    expect(getAffiliateCode()).toBeNull();
    expect(
      window.localStorage.getItem("orbmetrics_affiliate_attribution"),
    ).toBeNull();
  });
});

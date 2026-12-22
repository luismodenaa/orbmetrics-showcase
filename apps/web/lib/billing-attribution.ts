import type { BillingInterval, BillingPlan } from "./billing-plans";

export type { BillingInterval, BillingPlan } from "./billing-plans";

const AFFILIATE_KEY = "orbmetrics_affiliate_attribution";
const SELECTED_PLAN_KEY = "orbmetrics_selected_plan";
const SELECTED_BILLING_INTERVAL_KEY = "orbmetrics_selected_billing_interval";
const AFFILIATE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type ExpiringValue = { value: string; expiresAt: number };

export function normalizeBillingPlan(value?: string | null): BillingPlan | null {
  const normalized = value?.trim().toUpperCase();
  return normalized === "START" || normalized === "PRO" || normalized === "SCALE"
    ? normalized
    : null;
}

export function normalizeBillingInterval(
  value?: string | null,
): BillingInterval | null {
  const normalized = value?.trim().toUpperCase();
  if (["ANNUAL", "ANUAL", "YEARLY"].includes(normalized ?? "")) return "ANNUAL";
  if (["MONTHLY", "MENSAL"].includes(normalized ?? "")) return "MONTHLY";
  return null;
}

export function persistAffiliateCode(code: string): void {
  if (typeof window === "undefined") return;
  const value = code.trim().toUpperCase();
  if (!value) return;
  const payload: ExpiringValue = {
    value,
    expiresAt: Date.now() + AFFILIATE_TTL_MS,
  };
  window.localStorage.setItem(AFFILIATE_KEY, JSON.stringify(payload));
}

export function getAffiliateCode(): string | null {
  return getExpiringValue(AFFILIATE_KEY);
}

export function persistSelectedPlan(plan: BillingPlan): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SELECTED_PLAN_KEY, plan);
}

export function getSelectedPlan(): BillingPlan | null {
  if (typeof window === "undefined") return null;
  return normalizeBillingPlan(window.localStorage.getItem(SELECTED_PLAN_KEY));
}

export function persistSelectedBillingInterval(
  billingInterval: BillingInterval,
): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SELECTED_BILLING_INTERVAL_KEY, billingInterval);
}

export function getSelectedBillingInterval(): BillingInterval | null {
  if (typeof window === "undefined") return null;
  return normalizeBillingInterval(
    window.localStorage.getItem(SELECTED_BILLING_INTERVAL_KEY),
  );
}

export function registrationHref(
  href: string,
  plan: BillingPlan,
  billingInterval: BillingInterval,
): string {
  const url = new URL(href, "https://orbmetrics.local");
  url.searchParams.set("plan", plan);
  url.searchParams.set(
    "billing",
    billingInterval === "ANNUAL" ? "annual" : "monthly",
  );
  return `${url.pathname}${url.search}${url.hash}`;
}

function getExpiringValue(key: string): string | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ExpiringValue>;
    if (
      typeof parsed.value !== "string" ||
      typeof parsed.expiresAt !== "number" ||
      parsed.expiresAt <= Date.now()
    ) {
      window.localStorage.removeItem(key);
      return null;
    }
    return parsed.value;
  } catch {
    window.localStorage.removeItem(key);
    return null;
  }
}

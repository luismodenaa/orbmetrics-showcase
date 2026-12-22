"use client";

const STORAGE_KEY = "orbmetrics:last-scope-filter";

export interface StoredScopeFilter {
  companyId?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
}

function optionalNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

export function readLastScopeFilter(): StoredScopeFilter | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }

    const candidate = parsed as Record<string, unknown>;
    return {
      companyId: optionalNonEmptyString(candidate.companyId),
      marketplace: optionalNonEmptyString(candidate.marketplace),
      marketplaceAccountId: optionalNonEmptyString(
        candidate.marketplaceAccountId,
      ),
    };
  } catch {
    return null;
  }
}

export function persistLastScopeFilter(scope: StoredScopeFilter): void {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        companyId: optionalNonEmptyString(scope.companyId),
        marketplace: optionalNonEmptyString(scope.marketplace),
        marketplaceAccountId: optionalNonEmptyString(
          scope.marketplaceAccountId,
        ),
      } satisfies StoredScopeFilter),
    );
  } catch {
    // Private mode and blocked storage must not break the filters.
  }
}

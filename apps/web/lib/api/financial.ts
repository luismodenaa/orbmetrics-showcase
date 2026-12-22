import type {
  FinancialCategory,
  FinancialCategoryType,
  FinancialEntry,
  FinancialEntryFilters,
  FinancialRecurrence,
  FinancialRecurrenceFilters,
  FinancialOverviewFilters,
  FinancialOverviewResponse,
  FinancialOverviewAttentionResponse,
  DreFilters,
  DreResponse,
  FinancialStatementSnapshot,
  PaginatedFinancialEntries,
} from "@/lib/types/financial";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const message =
      typeof body === "object" && body !== null && "message" in body
        ? String((body as { message: unknown }).message)
        : "Erro ao carregar dados financeiros";
    throw new Error(message);
  }
  return res.json();
}

export async function fetchFinancialCategories(params?: {
  type?: FinancialCategoryType;
  active?: boolean;
}): Promise<FinancialCategory[]> {
  const qs = new URLSearchParams();
  if (params?.type) qs.set("type", params.type);
  if (params?.active !== undefined) qs.set("active", String(params.active));
  return requestJson(`/api/financial/categories${qs.toString() ? `?${qs}` : ""}`);
}

export async function createFinancialCategory(
  body: Partial<FinancialCategory>,
): Promise<FinancialCategory> {
  return requestJson("/api/financial/categories", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateFinancialCategory(
  id: string,
  body: Partial<FinancialCategory>,
): Promise<FinancialCategory> {
  return requestJson(`/api/financial/categories/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function deleteFinancialCategory(id: string): Promise<void> {
  await requestJson(`/api/financial/categories/${id}`, { method: "DELETE" });
}

export async function fetchFinancialEntries(
  filters: FinancialEntryFilters,
): Promise<PaginatedFinancialEntries> {
  const qs = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== "") qs.set(key, String(value));
  });
  return requestJson(`/api/financial/entries?${qs.toString()}`);
}

export async function createFinancialEntry(
  body: Record<string, unknown>,
): Promise<FinancialEntry> {
  return requestJson("/api/financial/entries", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateFinancialEntry(
  id: string,
  body: Record<string, unknown>,
): Promise<FinancialEntry> {
  return requestJson(`/api/financial/entries/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function deleteFinancialEntry(id: string): Promise<void> {
  await requestJson(`/api/financial/entries/${id}`, { method: "DELETE" });
}

export async function fetchFinancialRecurrences(
  filters: FinancialRecurrenceFilters = {},
): Promise<FinancialRecurrence[]> {
  const qs = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== "") qs.set(key, String(value));
  });
  return requestJson(`/api/financial/recurrences${qs.size ? `?${qs}` : ""}`);
}

export async function fetchFinancialOverview(
  filters: FinancialOverviewFilters,
  signal?: AbortSignal,
): Promise<FinancialOverviewResponse> {
  const qs = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== "") qs.set(key, String(value));
  });
  return requestJson(`/api/financial/overview?${qs.toString()}`, { signal });
}

export async function fetchFinancialOverviewAttention(
  filters: FinancialOverviewFilters,
  signal?: AbortSignal,
): Promise<FinancialOverviewAttentionResponse> {
  const qs = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== "") qs.set(key, String(value));
  });
  return requestJson(`/api/financial/overview/attention?${qs.toString()}`, { signal });
}

export async function createFinancialRecurrence(
  body: Record<string, unknown>,
): Promise<FinancialRecurrence> {
  return requestJson("/api/financial/recurrences", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function updateFinancialRecurrence(
  id: string,
  body: Record<string, unknown>,
): Promise<FinancialRecurrence> {
  return requestJson(`/api/financial/recurrences/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export async function deleteFinancialRecurrence(id: string): Promise<void> {
  await requestJson(`/api/financial/recurrences/${id}`, { method: "DELETE" });
}

export async function fetchFinancialDre(filters: DreFilters): Promise<DreResponse> {
  const qs = new URLSearchParams();
  if (filters.companyId) qs.set("companyId", filters.companyId);
  if (filters.marketplace) qs.set("marketplace", filters.marketplace);
  if (filters.monthKey) qs.set("monthKey", filters.monthKey);
  if (filters.periodStart) qs.set("periodStart", filters.periodStart);
  if (filters.periodEnd) qs.set("periodEnd", filters.periodEnd);
  if (filters.marketplaceAccountId) {
    qs.set("marketplaceAccountId", filters.marketplaceAccountId);
  }
  return requestJson(`/api/financial/dre?${qs.toString()}`);
}

export async function recomputeFinancialDre(
  body: DreFilters & { monthKey: string },
): Promise<FinancialStatementSnapshot> {
  return requestJson("/api/financial/dre/recompute", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function generateDueFinancialRecurrences(body?: {
  asOf?: string;
}): Promise<{ generated: number; skipped: number; processedRecurrences: number; recomputedMonths: string[] }> {
  return requestJson("/api/financial/recurrences/generate-due", {
    method: "POST",
    body: JSON.stringify(body ?? {}),
  });
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchFinancialEntries } from "@/lib/api/financial";
import type { FinancialEntryFilters, PaginatedFinancialEntries } from "@/lib/types/financial";

export function useFinancialEntries(filters: FinancialEntryFilters) {
  const [data, setData] = useState<PaginatedFinancialEntries | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchFinancialEntries(filters));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar lançamentos");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { data, loading, error, refresh };
}

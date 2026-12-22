"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchFinancialCategories } from "@/lib/api/financial";
import type { FinancialCategory, FinancialCategoryType } from "@/lib/types/financial";

export function useFinancialCategories(type?: FinancialCategoryType) {
  const [categories, setCategories] = useState<FinancialCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCategories(await fetchFinancialCategories(type ? { type } : undefined));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar categorias");
    } finally {
      setLoading(false);
    }
  }, [type]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { categories, loading, error, refresh };
}

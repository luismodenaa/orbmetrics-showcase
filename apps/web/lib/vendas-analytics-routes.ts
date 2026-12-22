/** Legacy `?tab=abc` na análise de vendas → rota dedicada (preserva demais query params). */
export function salesAnalysisTabLegacyRedirect(
  tab: string | undefined,
  params: Record<string, string | string[] | undefined>,
): string | null {
  if (tab !== "abc") return null;

  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "tab" || value === undefined) continue;
    const v = Array.isArray(value) ? value[0] : value;
    if (v) search.set(key, v);
  }

  const qs = search.toString();
  return qs
    ? `/dashboard/vendas/analise/curva-abc?${qs}`
    : "/dashboard/vendas/analise/curva-abc";
}

const TAB_REDIRECTS: Record<string, string> = {
  "visao-geral": "/dashboard/financeiro",
  lancamentos: "/dashboard/financeiro/movimentacoes",
  dre: "/dashboard/financeiro/dre",
  recorrencias: "/dashboard/financeiro/recorrencias",
  categorias: "/dashboard/financeiro/categorias",
};

/** Legacy `?tab=` em rotas financeiras → rota dedicada (preserva demais query params). */
export function financeTabLegacyRedirect(
  tab: string | undefined,
  params: Record<string, string | string[] | undefined>,
): string | null {
  if (!tab || !(tab in TAB_REDIRECTS)) return null;

  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (key === "tab" || value === undefined) continue;
    const v = Array.isArray(value) ? value[0] : value;
    if (v) search.set(key, v);
  }

  const base = TAB_REDIRECTS[tab]!;
  const qs = search.toString();
  return qs ? `${base}?${qs}` : base;
}

export function normalizeItemCatalogSearch(value: string): string {
  return value.trim().toLocaleLowerCase("pt-BR");
}

export function matchesItemCatalogSearch(
  item: { title: string; sku?: string | null; externalId: string },
  search: string,
): boolean {
  const normalizedSearch = normalizeItemCatalogSearch(search);
  if (!normalizedSearch) return true;

  return [item.title, item.externalId, item.sku]
    .filter((value): value is string => Boolean(value))
    .some((value) =>
      value.toLocaleLowerCase("pt-BR").includes(normalizedSearch),
    );
}

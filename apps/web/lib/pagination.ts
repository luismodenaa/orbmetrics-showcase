export type PaginationRangeEntry = number | "...";

export function normalizePage(value: unknown): number {
  const parsed =
    typeof value === "number" ? value : Number(String(value ?? "").trim());

  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }

  return Math.floor(parsed);
}

export function normalizeTotalPages(value: unknown): number {
  const parsed =
    typeof value === "number" ? value : Number(String(value ?? "").trim());

  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }

  return Math.floor(parsed);
}

export function clampPage(page: unknown, totalPages: unknown): number {
  return Math.min(normalizePage(page), normalizeTotalPages(totalPages));
}

export function buildPageRange(
  page: unknown,
  totalPages: unknown,
): PaginationRangeEntry[] {
  const total = normalizeTotalPages(totalPages);
  const current = clampPage(page, total);

  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }

  const pages: PaginationRangeEntry[] = [1];

  if (current > 3) pages.push("...");

  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let pageNumber = start; pageNumber <= end; pageNumber += 1) {
    pages.push(pageNumber);
  }

  if (current < total - 2) pages.push("...");

  pages.push(total);
  return pages;
}

export function getPaginationWindow({
  page,
  pageSize,
  total,
}: {
  page: unknown;
  pageSize: unknown;
  total: unknown;
}) {
  const parsedTotal =
    typeof total === "number" ? total : Number(String(total ?? "").trim());
  const parsedPageSize =
    typeof pageSize === "number"
      ? pageSize
      : Number(String(pageSize ?? "").trim());
  const safeTotal =
    Number.isFinite(parsedTotal) && parsedTotal > 0
      ? Math.floor(parsedTotal)
      : 0;
  const safePageSize =
    Number.isFinite(parsedPageSize) && parsedPageSize > 0
      ? Math.floor(parsedPageSize)
      : 1;
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const currentPage = clampPage(page, totalPages);

  return {
    page: currentPage,
    totalPages,
    pageStart: safeTotal === 0 ? 0 : (currentPage - 1) * safePageSize + 1,
    pageEnd: Math.min(currentPage * safePageSize, safeTotal),
  };
}

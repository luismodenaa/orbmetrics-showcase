"use client";

import { DashboardPagination } from "@/app/dashboard/_components/dashboard-pagination";
import { getPaginationWindow } from "@/lib/pagination";

export function FinancialPagination({
  page,
  totalPages,
  total,
  limit,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  onPage: (page: number) => void;
}) {
  const pagination = getPaginationWindow({ page, pageSize: limit, total });

  return (
    <DashboardPagination
      page={pagination.page}
      totalPages={totalPages}
      pageStart={pagination.pageStart}
      pageEnd={pagination.pageEnd}
      total={total}
      itemLabel="lançamentos"
      onPage={onPage}
    />
  );
}

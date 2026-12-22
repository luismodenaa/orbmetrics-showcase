"use client";

import { Skeleton } from "@/components/ui/skeleton";

export function OrdersStatsSkeleton() {
  return (
    <div className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 xl:grid-cols-5">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="bg-card p-4 sm:p-5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-3 h-7 w-28" />
          <Skeleton className="mt-2 h-3 w-20" />
        </div>
      ))}
    </div>
  );
}

function DesktopRow() {
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(6rem,.8fr)_minmax(6rem,.7fr)_minmax(7rem,.8fr)_2.5rem] items-center gap-3 border-b border-border px-4 py-3 last:border-0 lg:grid-cols-[minmax(0,2fr)_minmax(6rem,.8fr)_minmax(6rem,.7fr)_minmax(6rem,.65fr)_minmax(7rem,.8fr)_2.5rem]">
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="mt-2 h-3 w-1/2" />
        </div>
      </div>
      <Skeleton className="h-6 w-20 rounded-md" />
      <Skeleton className="hidden h-4 w-16 lg:block" />
      <Skeleton className="ml-auto h-4 w-20" />
      <div className="space-y-2">
        <Skeleton className="ml-auto h-4 w-20" />
        <Skeleton className="ml-auto h-3 w-10" />
      </div>
      <Skeleton className="size-9 rounded-lg" />
    </div>
  );
}

function MobileRow() {
  return (
    <div className="bg-card p-4">
      <div className="flex items-start gap-3">
        <Skeleton className="size-10 shrink-0 rounded-lg" />
        <div className="flex-1">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="mt-2 h-3 w-1/2" />
        </div>
        <Skeleton className="h-6 w-20 rounded-md" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="ml-auto h-8 w-24" />
      </div>
    </div>
  );
}

export function OrdersTableSkeleton() {
  return (
    <>
      <div className="hidden overflow-hidden rounded-xl border border-border md:block">
        {Array.from({ length: 8 }).map((_, index) => (
          <DesktopRow key={index} />
        ))}
      </div>
      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border md:hidden">
        {Array.from({ length: 4 }).map((_, index) => (
          <MobileRow key={index} />
        ))}
      </div>
    </>
  );
}

import { cn } from "@/lib/utils";

interface MarginCellProps {
  margin: number | undefined | null;
}

export function MarginCell({ margin }: MarginCellProps) {
  const value = margin ?? 0;

  const dotColor =
    value >= 20 ? "bg-green-500" : value >= 10 ? "bg-amber-500" : "bg-red-500";

  return (
    <div className="flex items-center justify-end gap-2">
      <div className={cn("w-2 h-2 rounded-full shrink-0", dotColor)} />
      <span className="text-sm tabular-nums">{value.toFixed(0)}%</span>
    </div>
  );
}

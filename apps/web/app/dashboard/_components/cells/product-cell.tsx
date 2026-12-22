import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import type { DashboardTopItem } from "@/lib/types/dashboard";

function formatMarketplace(marketplace: string): string {
  return marketplace.replace(/_/g, " ");
}

export function ProductCell({ item }: { item: DashboardTopItem }) {
  return (
    <div className="flex items-center gap-3">
      <ProductThumbnail
        src={item.thumbnail}
        alt={item.title}
        size={36}
        className="h-9 w-9 rounded-md"
      />
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground truncate max-w-50">
          {item.title}
        </p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {item.soldQty ?? 0} vendas · {formatMarketplace(item.marketplace)}
        </p>
      </div>
    </div>
  );
}

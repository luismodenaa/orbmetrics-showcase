import { Badge } from "@/components/ui/badge";
import {
  getFeatureAvailabilityBadge,
  getFeatureAvailabilityLabel,
  type MarketplaceProductFeature,
} from "@/lib/marketplace-product-availability";
import { cn } from "@/lib/utils";

export function MarketplaceAvailabilityBadge({
  feature,
  className,
}: {
  feature: MarketplaceProductFeature;
  className?: string;
}) {
  const badge = getFeatureAvailabilityBadge(feature);
  const label = getFeatureAvailabilityLabel(feature);

  if (!badge || !label) return null;

  return (
    <Badge
      variant="outline"
      title={label}
      aria-label={label}
      className={cn(
        "shrink-0 border-primary/25 bg-primary/8 px-1.5 py-0 text-[10px] font-semibold text-primary",
        className,
      )}
    >
      {badge}
    </Badge>
  );
}

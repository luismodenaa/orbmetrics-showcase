import { cn } from "@/lib/utils";
import {
  PROMOTION_TYPE_LABELS,
  PROMOTION_TYPE_COLORS,
} from "@/lib/types/promotions";
import type { PromotionType } from "@/lib/types/promotions";
import { isLightningPromotion } from "../_lib/promotion-business-rules";

export function PromotionTypeBadge({
  type,
  promotionId,
}: {
  type: PromotionType | string;
  promotionId?: string | null;
}) {
  const lightning = isLightningPromotion(type, promotionId);
  const label = lightning
    ? PROMOTION_TYPE_LABELS.LIGHTNING
    : PROMOTION_TYPE_LABELS[type] ?? type;
  const colors = lightning
    ? PROMOTION_TYPE_COLORS.LIGHTNING
    : PROMOTION_TYPE_COLORS[type] ?? {
        bg: "bg-muted",
        text: "text-muted-foreground",
      };

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide shrink-0",
        colors.bg,
        colors.text,
      )}
    >
      {label}
    </span>
  );
}

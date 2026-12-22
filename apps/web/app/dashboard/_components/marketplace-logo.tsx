import Image from "next/image";
import { cn } from "@/lib/utils";

const MARKETPLACE_LOGO: Record<string, string> = {
  MERCADO_LIVRE: "/marketplaces/mercadolivre-logo.png",
  SHOPEE: "/marketplaces/shoppe-logo.png",
};

const MARKETPLACE_LABEL: Record<string, string> = {
  MERCADO_LIVRE: "Mercado Livre",
  SHOPEE: "Shopee",
  AMAZON: "Amazon",
  MAGALU: "Magalu",
};

const MARKETPLACE_FALLBACK: Record<string, { label: string; className: string }> =
  {
    AMAZON: { label: "Amazon", className: "bg-orange-400/10 text-orange-500" },
    MAGALU: { label: "Magalu", className: "bg-blue-500/10 text-blue-600" },
  };

interface MarketplaceLogoProps {
  marketplace: string;
  size?: number;
  className?: string;
}

export function MarketplaceLogo({
  marketplace,
  size = 20,
  className,
}: MarketplaceLogoProps) {
  const logo = MARKETPLACE_LOGO[marketplace];
  const label = MARKETPLACE_LABEL[marketplace] ?? marketplace;

  if (logo) {
    return (
      <Image
        src={logo}
        alt={label}
        title={label}
        width={size}
        height={size}
        className={cn("object-contain shrink-0", className)}
        unoptimized
      />
    );
  }

  const fallback = MARKETPLACE_FALLBACK[marketplace] ?? {
    label,
    className: "bg-muted text-muted-foreground",
  };

  return (
    <span
      title={fallback.label}
      className={cn(
        "inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0",
        fallback.className,
        className,
      )}
    >
      {fallback.label}
    </span>
  );
}

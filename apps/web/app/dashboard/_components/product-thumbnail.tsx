"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Package } from "lucide-react";
import { cn } from "@/lib/utils";

const PRODUCT_PLACEHOLDER_SRC = "/placeholder-product.svg";

interface ProductThumbnailProps {
  src?: string | null;
  alt: string;
  size?: number;
  className?: string;
  imageClassName?: string;
  iconClassName?: string;
}

function normalizeProductImageSrc(src?: string | null): string {
  const trimmed = src?.trim();
  if (!trimmed) return PRODUCT_PLACEHOLDER_SRC;
  return trimmed.replace(/^http:\/\//i, "https://");
}

export function ProductThumbnail({
  src,
  alt,
  size = 40,
  className,
  imageClassName,
  iconClassName,
}: ProductThumbnailProps) {
  const normalizedSrc = normalizeProductImageSrc(src);
  const [imageSrc, setImageSrc] = useState<string | null>(normalizedSrc);
  const isPlaceholder = imageSrc === PRODUCT_PLACEHOLDER_SRC;

  useEffect(() => {
    setImageSrc(normalizedSrc);
  }, [normalizedSrc]);

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden bg-muted",
        className,
      )}
    >
      {imageSrc ? (
        <Image
          src={imageSrc}
          alt={alt}
          width={size}
          height={size}
          className={cn(
            "h-full w-full object-cover",
            isPlaceholder && "object-contain p-1.5",
            imageClassName,
          )}
          unoptimized
          onError={() => {
            setImageSrc(isPlaceholder ? null : PRODUCT_PLACEHOLDER_SRC);
          }}
        />
      ) : (
        <Package
          className={cn("h-4 w-4 text-muted-foreground", iconClassName)}
        />
      )}
    </div>
  );
}

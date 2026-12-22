"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";

type ProductMockupProps = {
  variant?: "hero" | "compact";
  priority?: boolean;
  className?: string;
  highlightActive?: boolean;
  showMobile?: false | "lg";
};

export function ProductMockup({
  variant = "hero",
  priority = false,
  className,
  highlightActive = false,
}: ProductMockupProps) {
  const isHero = variant === "hero";
  const sizes = isHero
    ? "(min-width: 1280px) 920px, 100vw"
    : "(min-width: 1024px) 50vw, 100vw";

  return (
    <div
      className={cn(
        "relative w-full",
        isHero && "min-h-[260px] sm:min-h-[340px] lg:min-h-[420px]",
        !isHero && "min-h-[200px]",
        className,
      )}
    >
      <Image
        src="/lp-hero/img-hero-dark1.png"
        alt="OrbMetrics — dashboard em tema claro no laptop e celular"
        width={1600}
        height={1067}
        sizes={sizes}
        className={cn(
          "h-auto w-full dark:hidden",
          isHero && "drop-shadow-[0_8px_40px_rgba(0,0,0,0.12)]",
        )}
        priority={priority}
        loading={priority ? "eager" : "lazy"}
      />
      <Image
        src="/lp-hero/img-hero-dark1.png"
        alt="OrbMetrics — dashboard em tema escuro no laptop e celular"
        width={1600}
        height={1067}
        sizes={sizes}
        className={cn(
          "hidden h-auto w-full dark:block",
          isHero && "drop-shadow-[0_8px_40px_rgba(0,0,0,0.35)]",
        )}
        priority={priority}
        loading={priority ? "eager" : "lazy"}
      />
      {highlightActive ? (
        <div
          className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-primary/50 ring-offset-2 ring-offset-background"
          aria-hidden
        />
      ) : null}
    </div>
  );
}

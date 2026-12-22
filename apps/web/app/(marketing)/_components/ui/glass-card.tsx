import { cn } from "@/lib/utils";

type GlassCardProps = React.ComponentProps<"div"> & {
  hover?: boolean;
};

export function GlassCard({
  className,
  hover = false,
  children,
  ...props
}: GlassCardProps) {
  return (
    <div
      className={cn(
        "marketing-glass rounded-xl",
        hover &&
          "transition-transform duration-300 hover:-translate-y-0.5 hover:shadow-[0_12px_40px_-12px_color-mix(in_oklch,var(--primary)_25%,transparent)]",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

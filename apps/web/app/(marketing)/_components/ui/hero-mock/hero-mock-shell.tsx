import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type HeroSceneNav = {
  id: string;
  label: string;
};

type HeroMockShellProps = {
  children: ReactNode;
  className?: string;
  sceneLabel: string;
  sceneIndex: number;
  scenes: readonly HeroSceneNav[];
  onSceneSelect: (index: number) => void;
};

export function HeroMockShell({
  children,
  className,
  sceneLabel,
  sceneIndex,
  scenes,
  onSceneSelect,
}: HeroMockShellProps) {
  return (
    <div
      className={cn(
        "hero-mock-shell relative flex h-[360px] w-full flex-col overflow-hidden rounded-lg border border-border/60 bg-card shadow-sm sm:h-[400px] lg:h-[420px]",
        className,
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/50 px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-red-400/80" aria-hidden />
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400/80" aria-hidden />
          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400/80" aria-hidden />
          <span className="ml-1 truncate text-[10px] font-medium text-muted-foreground">
            OrbMetrics
          </span>
        </div>
        <span className="shrink-0 text-[10px] font-semibold text-foreground">
          {sceneLabel}
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-2.5 sm:p-3">
        {children}
      </div>

      <div className="flex shrink-0 items-center justify-center gap-2 border-t border-border/50 bg-muted/30 py-2">
        {scenes.map((scene, i) => (
          <button
            key={scene.id}
            type="button"
            onClick={() => onSceneSelect(i)}
            className={cn(
              "h-1.5 rounded-full transition-all duration-300",
              i === sceneIndex
                ? "w-5 bg-[#5B4AE4]"
                : "w-1.5 bg-muted-foreground/35 hover:bg-muted-foreground/55",
            )}
            aria-label={scene.label}
            aria-current={i === sceneIndex ? "true" : undefined}
          />
        ))}
      </div>
    </div>
  );
}

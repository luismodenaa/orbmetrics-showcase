"use client";

import type { ReactNode } from "react";
import { SectionGuideShell } from "@/components/dashboard/section-guide-shell";
import { ItemTagBadge, ITEM_TAG_CONFIG, ITEM_TAG_GUIDE_ORDER } from "./item-tag-badge";

interface ClassificationGuideShellProps {
  children: ReactNode;
}

export function ClassificationGuideShell({ children }: ClassificationGuideShellProps) {
  return (
    <SectionGuideShell
      panelId="classification-guide-panel"
      panel={
        <>
          <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
            Cada produto vendido no período recebe uma classificação com base na
            evolução do faturamento e na margem em relação ao período anterior.
          </p>
          <ul className="space-y-3">
            {ITEM_TAG_GUIDE_ORDER.map((tag) => {
              const config = ITEM_TAG_CONFIG[tag];
              return (
                <li key={tag} className="flex flex-col gap-1.5 sm:flex-row sm:gap-3">
                  <div className="shrink-0 sm:w-44">
                    <ItemTagBadge tag={tag} />
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {config.description}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      }
    >
      {children}
    </SectionGuideShell>
  );
}

"use client";

import {
  useId,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export interface IAnalysisWorkspaceTab {
  id: string;
  label: string;
  content: ReactNode;
}

interface IAnalysisWorkspaceProps {
  title: string;
  description?: string;
  tabs: IAnalysisWorkspaceTab[];
  defaultTab?: string;
  className?: string;
}

export function AnalysisWorkspace({
  title,
  description,
  tabs,
  defaultTab,
  className,
}: IAnalysisWorkspaceProps) {
  const baseId = useId();
  const fallbackTab = tabs[0]?.id ?? "";
  const [activeTab, setActiveTab] = useState(defaultTab ?? fallbackTab);
  const resolvedTab = tabs.some((tab) => tab.id === activeTab)
    ? activeTab
    : fallbackTab;
  const activeContent = tabs.find((tab) => tab.id === resolvedTab)?.content;

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) {
    if (tabs.length < 2) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    }
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = tabs.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    const nextTab = tabs[nextIndex];
    setActiveTab(nextTab.id);
    document.getElementById(`${baseId}-${nextTab.id}-tab`)?.focus();
  }

  return (
    <section
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-card",
        className,
      )}
    >
      <div className="border-b border-border px-4 pt-4 sm:px-5 sm:pt-5">
        <div>
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          {description ? (
            <p className="mt-1 text-sm leading-5 text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        <div
          role="tablist"
          aria-label={title}
          className="mt-4 flex min-w-0 flex-wrap gap-1"
        >
          {tabs.map((tab, index) => {
            const selected = tab.id === resolvedTab;
            return (
              <button
                key={tab.id}
                id={`${baseId}-${tab.id}-tab`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${baseId}-${tab.id}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={cn(
                  "min-h-11 border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selected
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {tabs.map((tab) => (
        <div
          key={tab.id}
          id={`${baseId}-${tab.id}-panel`}
          role="tabpanel"
          aria-labelledby={`${baseId}-${tab.id}-tab`}
          hidden={tab.id !== resolvedTab}
          className="p-4 sm:p-5"
        >
          {tab.id === resolvedTab ? activeContent : null}
        </div>
      ))}
    </section>
  );
}

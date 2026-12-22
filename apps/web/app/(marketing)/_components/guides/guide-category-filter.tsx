"use client";

import { useState } from "react";
import type { Guide, GuideCategory } from "../../_lib/guides-content";
import { GUIDE_CATEGORY_LABELS } from "../../_lib/guides-content";
import { GuideCard } from "./guide-card";
import { cn } from "@/lib/utils";

const FILTERS: Array<{ id: GuideCategory | "all"; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "margem", label: GUIDE_CATEGORY_LABELS.margem },
  { id: "anuncios", label: GUIDE_CATEGORY_LABELS.anuncios },
  { id: "produtos", label: GUIDE_CATEGORY_LABELS.produtos },
  { id: "operacao", label: GUIDE_CATEGORY_LABELS.operacao },
];

type GuideCategoryFilterProps = {
  guides: Guide[];
};

export function GuideCategoryFilter({ guides }: GuideCategoryFilterProps) {
  const [active, setActive] = useState<GuideCategory | "all">("all");

  const filtered =
    active === "all"
      ? guides
      : guides.filter((guide) => guide.category === active);

  return (
    <div>
      <div
        className="mb-9 flex flex-wrap gap-2"
        aria-label="Filtrar guias por categoria"
      >
        {FILTERS.map((filter) => (
          <button
            key={filter.id}
            type="button"
            aria-pressed={active === filter.id}
            onClick={() => setActive(filter.id)}
            className={cn(
              "min-h-11 rounded-full border px-4 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-violet-400",
              active === filter.id
                ? "border-white bg-white text-[#08080a]"
                : "border-white/[0.09] bg-white/[0.025] text-white/48 hover:border-white/18 hover:bg-white/[0.05] hover:text-white",
            )}
          >
            {filter.label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((guide, index) => (
          <GuideCard key={guide.slug} guide={guide} featured={active === "all" && index === 0} />
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-white/42">
          Nenhum guia nesta categoria ainda.
        </p>
      ) : null}
    </div>
  );
}

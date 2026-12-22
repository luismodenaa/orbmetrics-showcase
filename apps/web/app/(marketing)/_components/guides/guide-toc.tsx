"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { GuideSection } from "../../_lib/guides-content";
import { cn } from "@/lib/utils";

type GuideTocProps = {
  sections: GuideSection[];
};

export function GuideToc({ sections }: GuideTocProps) {
  const [open, setOpen] = useState(false);

  const links = (
    <ul className="space-y-2">
      {sections.map((section) => (
        <li key={section.id}>
          <a
            href={`#${section.id}`}
            className="block rounded-sm text-sm leading-5 text-white/42 transition-colors hover:text-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
            onClick={() => setOpen(false)}
          >
            {section.title}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {/* Mobile: collapsible */}
      <div className="mb-8 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-12 w-full items-center justify-between rounded-xl border border-white/[0.09] bg-white/[0.03] px-4 py-3 text-sm font-medium text-white/78 outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          aria-expanded={open}
        >
          Sumário do artigo
          <ChevronDown
            className={cn("h-4 w-4 transition-transform", open && "rotate-180")}
            aria-hidden
          />
        </button>
        {open ? <div className="mt-3 px-1">{links}</div> : null}
      </div>

      {/* Desktop: sticky sidebar */}
      <aside className="hidden lg:block">
        <nav
          aria-label="Sumário do artigo"
          className="sticky top-24 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5"
        >
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.15em] text-white/32">
            Neste artigo
          </p>
          {links}
        </nav>
      </aside>
    </>
  );
}

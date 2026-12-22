import Link from "next/link";
import { ArrowUpRight, Clock } from "lucide-react";
import type { Guide } from "../../_lib/guides-content";
import { GUIDE_CATEGORY_LABELS } from "../../_lib/guides-content";
import { cn } from "@/lib/utils";

type GuideCardProps = {
  guide: Guide;
  className?: string;
  featured?: boolean;
};

export function GuideCard({ guide, className, featured = false }: GuideCardProps) {
  return (
    <Link
      href={`/guias/${guide.slug}`}
      className={cn(
        "group relative flex h-full min-h-[260px] flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-white/[0.025] p-6 outline-none transition-[border-color,background-color,transform] hover:-translate-y-0.5 hover:border-violet-300/25 hover:bg-white/[0.04] focus-visible:ring-2 focus-visible:ring-violet-400 sm:p-7",
        featured && "min-h-[330px] sm:col-span-2 sm:p-9 lg:col-span-2",
        className,
      )}
    >
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-56 rounded-full bg-violet-500/0 blur-3xl transition-colors duration-500 group-hover:bg-violet-500/10" />
      <div className="relative flex h-full flex-col">
        <div className="mb-auto flex items-start justify-between gap-5">
          <span className="inline-flex w-fit rounded-full border border-violet-300/15 bg-violet-300/[0.07] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-200/75">
            {GUIDE_CATEGORY_LABELS[guide.category]}
          </span>
          <ArrowUpRight className="size-4 text-white/24 transition-colors group-hover:text-violet-200" aria-hidden />
        </div>
        <h2 className={cn("mt-10 text-xl font-semibold leading-tight tracking-[-0.035em] text-white transition-colors group-hover:text-violet-100", featured && "max-w-2xl text-2xl sm:text-4xl")}>
          {guide.title}
        </h2>
        <p className={cn("mt-3 max-w-2xl flex-1 text-sm leading-6 text-white/45", featured && "text-base leading-7")}>
          {guide.description}
        </p>
        <div className="mt-7 flex items-center gap-1.5 text-xs text-white/32">
          <Clock className="h-3.5 w-3.5" aria-hidden />
          <span>{guide.readTimeMin} min de leitura</span>
        </div>
      </div>
    </Link>
  );
}

import Link from "next/link";
import { ChevronRight } from "lucide-react";

type GuideBreadcrumbProps = {
  title: string;
};

export function GuideBreadcrumb({ title }: GuideBreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className="mb-6">
      <ol className="flex flex-wrap items-center gap-1.5 text-sm text-white/36">
        <li>
          <Link href="/" className="inline-flex min-h-11 items-center rounded-sm transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
            Home
          </Link>
        </li>
        <li aria-hidden>
          <ChevronRight className="h-3.5 w-3.5" />
        </li>
        <li>
          <Link href="/guias" className="inline-flex min-h-11 items-center rounded-sm transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
            Guias
          </Link>
        </li>
        <li aria-hidden>
          <ChevronRight className="h-3.5 w-3.5" />
        </li>
        <li>
          <span className="line-clamp-1 font-medium text-white/68">{title}</span>
        </li>
      </ol>
    </nav>
  );
}

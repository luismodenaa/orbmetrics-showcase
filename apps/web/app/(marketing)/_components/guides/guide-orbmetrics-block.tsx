import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Check } from "lucide-react";

type GuideOrbmetricsBlockProps = {
  title: string;
  bullets: string[];
  screenshot?: { light: string; dark: string };
};

export function GuideOrbmetricsBlock({
  title,
  bullets,
  screenshot,
}: GuideOrbmetricsBlockProps) {
  return (
    <div className="overflow-hidden rounded-2xl border border-violet-300/15 bg-[linear-gradient(135deg,rgba(139,92,246,.10),rgba(255,255,255,.025))]">
      <div className="grid gap-6 p-5 sm:grid-cols-2 sm:p-6">
        <div className="flex flex-col justify-center">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-violet-200/70">
            OrbMetrics
          </p>
          <h3 className="mb-4 text-xl font-semibold tracking-[-0.025em] text-white">
            {title}
          </h3>
          <ul className="mb-6 space-y-3">
            {bullets.map((bullet) => (
              <li key={bullet} className="flex gap-2.5 text-sm leading-6 text-white/52">
                <Check className="mt-1 h-4 w-4 shrink-0 text-violet-300" aria-hidden />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
          <Link href="/register" className="inline-flex min-h-11 w-fit items-center justify-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-[#08080a] transition-colors hover:bg-white/88 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
            Criar conta
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>

        {screenshot ? (
          <div className="w-full self-start">
            <Image
              src={screenshot.dark}
              alt=""
              width={1200}
              height={750}
              className="block h-auto w-full rounded-xl border border-white/[0.09]"
              sizes="(min-width: 640px) 50vw, 100vw"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

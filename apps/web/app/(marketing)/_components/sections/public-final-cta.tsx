import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LandingCtaLink } from "../landing-cta-link";

type PublicFinalCtaProps = { headline?: string; sub?: string };

export function PublicFinalCta({
  headline = "Sua margem já está nos dados. Falta enxergar.",
  sub = "Conecte sua operação e acompanhe vendas, custos, produtos e Ads em uma leitura preparada para decisão.",
}: PublicFinalCtaProps) {
  return (
    <section className="relative isolate overflow-hidden border-t border-white/[0.07] py-24 sm:py-32">
      <div className="pointer-events-none absolute inset-x-[15%] bottom-[-55%] h-[520px] rounded-full bg-violet-600/16 blur-[150px]" aria-hidden />
      <div className="relative mx-auto max-w-4xl px-4 text-center sm:px-6">
        <h2 className="text-balance text-4xl font-semibold tracking-[-0.045em] text-white sm:text-6xl sm:leading-[1]">{headline}</h2>
        <p className="mx-auto mt-6 max-w-2xl text-pretty text-base leading-7 text-white/54 sm:text-lg">{sub}</p>
        <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
          <LandingCtaLink href="/register" cta="free_trial" location="final_cta" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 text-sm font-semibold text-[#08080a] transition-colors hover:bg-white/88 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            Criar conta
            <ArrowRight className="size-4" aria-hidden />
          </LandingCtaLink>
          <Link href="/pricing" className="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/12 px-6 text-sm font-medium text-white transition-colors hover:border-white/24 hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Ver planos</Link>
        </div>
      </div>
    </section>
  );
}

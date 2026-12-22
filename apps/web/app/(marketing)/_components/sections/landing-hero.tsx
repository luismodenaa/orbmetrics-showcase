import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, Check } from "lucide-react";
import { orderLimitLabel } from "@/lib/plan-offer";
import { LandingCtaLink } from "../landing-cta-link";
import { DashboardSpotlight } from "../ui/dashboard-spotlight";

const PRODUCT_FACTS = [
  "Operação multi-contas",
  "Margem com CMV, frete, taxas e Ads",
];

export function LandingHero({ plansV2Available }: { plansV2Available: boolean }) {
  return (
    <section className="relative isolate overflow-hidden border-b border-white/[0.07]">
      <div className="orb-ambient-field" aria-hidden />

      <div className="relative mx-auto max-w-7xl px-4 pb-20 pt-20 sm:px-6 sm:pb-24 sm:pt-28 lg:px-8 lg:pt-32">
        <div className="orb-hero-copy mx-auto max-w-4xl text-center">
          <h1 className="text-balance text-[clamp(2.8rem,7vw,6.8rem)] font-semibold leading-[0.94] tracking-[-0.055em] text-white">
            Veja o lucro real da sua operação de marketplace.
          </h1>
          <p className="mx-auto mt-7 max-w-2xl text-pretty text-base leading-7 text-white/62 sm:text-lg sm:leading-8">
            Conecte sua operação e veja onde frete, custos e Ads reduzem sua
            margem. Decida o que vale vender, anunciar ou promover.
          </p>
          <div className="mt-9 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <LandingCtaLink
              href="/register"
              cta="free_trial"
              location="hero"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 text-sm font-semibold text-[#08080a] transition-colors hover:bg-white/88 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              {plansV2Available ? "Começar no Free" : "Criar conta"}
              <ArrowRight className="size-4" aria-hidden />
            </LandingCtaLink>
            <Link
              href="/#produto"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-white/12 px-6 text-sm font-medium text-white transition-colors hover:border-white/24 hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Ver o produto
              <ArrowDown className="size-4" aria-hidden />
            </Link>
          </div>
          <p className="mt-5 text-base font-semibold text-white/85">
            {plansV2Available
              ? `${orderLimitLabel("FREE")} · sem cartão ou cobrança automática`
              : "Cadastro sem cartão"}
          </p>
          <p className="mx-auto mt-6 max-w-xl text-pretty text-sm leading-6 text-foreground/80">
            <strong className="font-semibold text-foreground">Conexões oficiais com Mercado Livre e Shopee.</strong>{" "}
            Você autoriza o acesso no próprio marketplace, sem compartilhar sua senha com a OrbMetrics.
          </p>

          <ul
            className="mx-auto mt-10 flex max-w-3xl flex-col items-center justify-center gap-3 text-sm text-white/52 sm:flex-row sm:gap-6"
            aria-label="Capacidades verificadas do produto"
          >
            {PRODUCT_FACTS.map((fact) => (
              <li key={fact} className="flex items-center gap-2">
                <Check className="size-4 text-violet-300" aria-hidden />
                <span>{fact}</span>
              </li>
            ))}
          </ul>

          <div className="mt-8 flex items-center justify-center gap-5 text-white/48">
            <Image
              src="/marketplaces/mercadolivre-logo.png"
              alt="Mercado Livre"
              width={130}
              height={34}
              className="h-7 w-auto object-contain opacity-75 grayscale transition hover:opacity-100 hover:grayscale-0"
            />
            <span className="h-5 w-px bg-white/10" aria-hidden />
            <Image
              src="/marketplaces/shoppe-logo.png"
              alt="Shopee"
              width={92}
              height={34}
              className="h-7 w-auto object-contain opacity-75 grayscale transition hover:opacity-100 hover:grayscale-0"
            />
          </div>
        </div>

        <div id="produto" className="scroll-mt-24 pt-16 sm:pt-20">
          <DashboardSpotlight />
          <div className="mt-6 flex flex-col items-center gap-4 text-center sm:flex-row sm:justify-between sm:text-left">
            <p className="text-sm text-muted-foreground">Prévia ilustrativa. Veja sua própria operação ao conectar uma conta.</p>
            <LandingCtaLink
              href="/register"
              cta="free_trial"
              location="product_preview"
              className="inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-foreground px-6 text-sm font-semibold text-background transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto"
            >
              Acompanhar meus dados
              <ArrowRight className="size-4" aria-hidden />
            </LandingCtaLink>
          </div>
        </div>
      </div>
    </section>
  );
}

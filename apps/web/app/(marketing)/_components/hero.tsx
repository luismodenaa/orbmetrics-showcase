"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, LayoutDashboard, BadgeCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

const trustPoints = [
  "Vendas, lucro real, publicidade e promoções em uma visão unificada",
  "Indicadores claros para decidir com mais controle e previsibilidade",
  "Beta aberto por tempo limitado antes da abertura comercial completa",
];

const highlights = [
  {
    icon: LayoutDashboard,
    title: "Unificado",
    desc: "Vendas, margem e anúncios na mesma leitura.",
  },
  {
    icon: BadgeCheck,
    title: "Claro",
    desc: "Menos planilha, mais decisão com número na mesa.",
  },
];

export function Hero() {
  return (
    <section className="relative isolate overflow-hidden border-b border-border/60 bg-background">
      {/* Lavagem: só gradiente (sem filter blur). Usar color-mix — var(--primary)/0.2 em gradiente costuma ser CSS inválido e some no browser. */}
      {/* Light (lg+) */}
      <div
        className="pointer-events-none absolute inset-0 z-0 hidden opacity-25 bg-[linear-gradient(390deg,transparent_0%,transparent_40%,color-mix(in_oklch,var(--primary)_22%,transparent)_64%,color-mix(in_oklch,var(--primary)_82%,transparent)_78%,transparent_100%)] lg:block dark:hidden"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute inset-0 z-0 hidden opacity-25 bg-[linear-gradient(390deg,transparent_0%,transparent_40%,color-mix(in_oklch,var(--primary)_22%,transparent)_64%,color-mix(in_oklch,var(--primary)_82%,transparent)_78%,transparent_100%)] dark:lg:block"
        aria-hidden
      />
      {/* Dark (lg+) — fundo quase preto precisa de mix bem maior para ler como “lavagem”. */}

      <div
        className="pointer-events-none absolute inset-0 z-0 hidden opacity-25 bg-[linear-gradient(390deg,transparent_0%,transparent_40%,color-mix(in_oklch,var(--primary)_22%,transparent)_64%,color-mix(in_oklch,var(--primary)_82%,transparent)_78%,transparent_100%)] dark:lg:block"
        aria-hidden
      />
      <div className="relative z-10 mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-2 lg:items-start lg:gap-x-20 lg:gap-y-12 lg:py-24 xl:gap-x-24">
        <div className="relative z-20 flex min-w-0 flex-col lg:pr-2">
          <p className="mb-4 text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase">
            Beta aberto por tempo limitado
          </p>

          <h1 className="mb-5 max-w-xl text-3xl leading-[1.12] font-bold tracking-tight text-foreground sm:text-4xl lg:text-[2.65rem]">
            <span className="block text-foreground">Sua operação clara.</span>
            <span className="mt-1 block">
              <span className="text-foreground">Decida e cresça </span>
              <span className="marketing-shimmer-text">rápido</span>
              <span className="text-foreground">.</span>
            </span>
          </h1>

          <p className="mb-8 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Centralize vendas, lucro real e publicidade
            em um painel — para decidir com mais velocidade e previsibilidade.
          </p>

          <div className="mb-8 flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link href="/register">
              <Button size="lg" className="w-full px-6 sm:w-auto">
                Quero acessar o beta
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/por-que-usar">
              <Button size="lg" variant="outline" className="w-full px-6 sm:w-auto">
                Por que usar?
              </Button>
            </Link>
          </div>

          <div className="mb-8 grid max-w-lg gap-4 sm:grid-cols-2">
            {highlights.map((item) => (
              <div
                key={item.title}
                className="flex gap-3 rounded-xl  px-2 py-3.5"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
                  <item.icon className="h-4 w-4" strokeWidth={2.25} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">{item.title}</p>
                  <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* <ul className="flex max-w-xl flex-col gap-3">
            {trustPoints.map((point) => (
              <li
                key={point}
                className="flex gap-3 text-sm leading-snug text-muted-foreground"
              >
                <Check
                  className="mt-0.5 h-4 w-4 shrink-0 text-foreground"
                  strokeWidth={2.5}
                />
                <span>{point}</span>
              </li>
            ))}
          </ul> */}
        </div>

        {/* Mockups só a partir de lg — composição “clássica”: desktop quase inteiro + mobile à frente à esquerda */}
        <div className="relative z-0 mx-auto hidden w-full min-w-0 max-w-[600px] lg:mx-0 lg:block lg:max-w-none lg:pl-0 xl:pl-2">
          <div className="relative aspect-5/4 min-h-[400px] w-full overflow-hidden sm:min-h-[460px] lg:min-h-[540px] xl:min-h-[580px]">
            <div className="absolute left-0 right-0 top-[2%] z-1 h-[min(80%,36rem)] w-full max-w-full rounded-xl shadow-[0_2px_8px_-2px_rgba(0,0,0,0.08),0_16px_48px_-8px_rgba(0,0,0,0.22)] sm:top-[3%] sm:h-[min(78%,34rem)] lg:top-[4%] lg:h-[min(80%,38rem)] xl:h-[min(82%,42rem)] dark:shadow-[0_2px_8px_-2px_rgba(0,0,0,0.35),0_16px_48px_-8px_rgba(0,0,0,0.45)]">
              <div className="relative h-full w-full overflow-hidden rounded-xl border border-border bg-muted/30">
                {/* Largura 100/0.6 ≈ 167%: só ~60% da arte visível, corte à direita (AbacatePay) */}
                <div className="absolute inset-y-0 left-0 w-[calc(100%/0.6)] min-[1700px]:w-[calc(100%/0.55)]">
                  <Image
                    src="/lp-hero/img-hero-dark1.png"
                    alt="OrbMetrics — dashboard em tema claro"
                    fill
                    sizes="(min-width: 1700px) 960px, (min-width: 1280px) 50vw, 90vw"
                    className="object-cover object-top-left dark:hidden"
                    priority
                    loading="eager"
                  />
                  <Image
                    src="/lp-hero/img-hero-dark1.png"
                    alt="OrbMetrics — dashboard em tema escuro"
                    fill
                    sizes="(min-width: 1700px) 960px, (min-width: 1280px) 50vw, 90vw"
                    className="hidden object-cover object-top-left dark:block"
                    priority
                    loading="eager"
                  />
                </div>
              </div>
            </div>

            <div className="absolute bottom-[2%] left-[4%] z-10 w-[46%] min-w-[168px] max-w-[260px] rounded-[1.25rem] shadow-[0_2px_8px_-2px_rgba(0,0,0,0.1),0_14px_36px_-10px_rgba(0,0,0,0.28)] sm:bottom-[3%] sm:left-[6%] sm:max-w-[280px] lg:bottom-[5%] lg:left-[8%] lg:w-[40%] lg:max-w-[300px] xl:left-[10%] xl:max-w-[320px] dark:shadow-[0_2px_8px_-2px_rgba(0,0,0,0.35),0_14px_36px_-10px_rgba(0,0,0,0.5)]">
              <div className="overflow-hidden rounded-[1.25rem] border border-border bg-background">
                <Image
                  src="/lp-hero/img-hero-dark1.png"
                  alt="OrbMetrics no celular — tema claro"
                  width={921}
                  height={1600}
                  className="block h-auto w-full dark:hidden"
                  sizes="(max-width: 640px) 46vw, (max-width: 1024px) 280px, 320px"
                  priority
                />
                <Image
                  src="/lp-hero/img-hero-dark1.png"
                  alt="OrbMetrics no celular — tema escuro"
                  width={913}
                  height={1600}
                  className="hidden h-auto w-full dark:block"
                  sizes="(max-width: 640px) 46vw, (max-width: 1024px) 280px, 320px"
                  priority
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

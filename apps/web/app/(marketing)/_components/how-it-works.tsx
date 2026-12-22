"use client";

import Image from "next/image";
import { Check } from "lucide-react";

const pillars = [
  {
    title: "Pare de fechar o dia no escuro",
    desc: "Centralize vendas, margem, taxas, frete e custo em uma leitura prática da operação.",
  },
  {
    title: "Enxergue o que realmente performa",
    desc: "Descubra quais produtos puxam resultado, quais anúncios merecem investimento e onde a rentabilidade está caindo.",
  },
  {
    title: "Decida mais rápido com contexto",
    desc: "Use comparativos e métricas de anúncios para escolher o que escalar, corrigir ou pausar.",
  },
];

export function HowItWorks() {
  return (
    <section className="bg-muted/35 py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mx-auto mb-14 max-w-3xl text-center">
          <p className="mb-3 text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase">
            Clareza operacional
          </p>
          <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Sua operação não precisa de mais planilhas. Precisa de clareza.
          </h2>
          <p className="mt-4 leading-relaxed text-muted-foreground">
            Quando vendas, anúncios, taxas, frete e custos ficam espalhados, o
            negócio cresce sem controle. O OrbMetrics reúne tudo em um painel
            que transforma leitura confusa em decisão prática.
          </p>
        </div>

        <div className="grid gap-12 lg:grid-cols-2 lg:items-start lg:gap-16">
          <div className="space-y-8">
            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
              <div className="border-b border-border bg-muted/40 px-4 py-3 sm:px-5">
                <p className="text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                  Produto
                </p>
              </div>
              <Image
                src="/lp-hero/img-hero-dark1.png"
                alt="Visão do painel OrbMetrics com indicadores consolidados (tema claro)"
                width={1600}
                height={917}
                className="block h-auto w-full dark:hidden"
              />
              <Image
                src="/lp-hero/img-hero-dark1.png"
                alt="Visão do painel OrbMetrics com indicadores consolidados (tema escuro)"
                width={2560}
                height={1467}
                className="hidden h-auto w-full dark:block"
              />
            </div>

            <div className="rounded-2xl border border-border bg-card p-6 sm:p-8">
              <p className="mb-4 text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase">
                Antes x depois
              </p>
              <div className="space-y-4">
                <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4">
                  <p className="mb-1.5 text-sm font-semibold text-foreground">
                    Antes
                  </p>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Planilhas, dados soltos, anúncio sem contexto e margem
                    desaparecendo sem ninguém perceber a tempo.
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-muted/30 p-4">
                  <p className="mb-1.5 text-sm font-semibold text-foreground">
                    Depois
                  </p>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    Um painel que mostra o que vender, o que ajustar e onde sua
                    operação realmente está ganhando dinheiro.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div>
            <p className="mb-6 text-xs font-semibold tracking-[0.16em] text-muted-foreground uppercase">
              O que muda na prática
            </p>
            <ul className="space-y-10">
              {pillars.map((pillar) => (
                <li key={pillar.title} className="flex gap-4">
                  <span className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-background">
                    <Check className="h-3.5 w-3.5 text-foreground" strokeWidth={2.5} />
                  </span>
                  <div>
                    <p className="text-lg font-semibold text-foreground">
                      {pillar.title}
                    </p>
                    <p className="mt-2 leading-relaxed text-muted-foreground">
                      {pillar.desc}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Navbar } from "../(marketing)/_components/navbar";
import { Footer } from "../(marketing)/_components/footer";
import { FinalCta } from "../(marketing)/_components/sections/final-cta";

const sections = [
  {
    id: "introducao",
    label: "O que muda no dia a dia?",
    title: "O que muda no dia a dia?",
    content: [
      "A OrbMetrics foi criada para sellers que precisam de clareza operacional sem montar relatórios manualmente a cada decisão.",
      "Vendas, custos, margem, produtos e publicidade passam a ser lidos no mesmo contexto — com menos tempo conciliando fontes e mais tempo entendendo o que merece atenção.",
    ],
  },
  {
    id: "integracao",
    label: "Como a integração funciona?",
    title: "Como a integração funciona?",
    content: [
      "Conecte seu marketplace em poucos passos e comece a visualizar os indicadores no mesmo painel.",
      "Não é preciso instalar nada: toda a operação acontece pela web, com atualização recorrente dos dados.",
    ],
  },
  {
    id: "taxas",
    label: "Como escolher um plano?",
    title: "Como escolher um plano?",
    content: [
      "Os planos acompanham a profundidade da análise que sua operação precisa: da visão essencial de vendas e margem até recursos avançados de anúncios, DRE e Curva ABC.",
      "Você pode criar sua conta sem cartão e comparar os planos antes de contratar.",
      "Para decidir com segurança, veja o comparativo completo de planos.",
    ],
  },
  {
    id: "perfil",
    label: "Para qual operação ela faz sentido?",
    title: "Para qual operação ela faz sentido?",
    content: [
      "É para você que vende em marketplace e quer sair do modo reativo para um modo de gestão com previsibilidade.",
      "Funciona especialmente bem para quem já sente dor em margem, crescimento, ranking, anúncios e decisões baseadas em feeling.",
    ],
  },
  {
    id: "suporte",
    label: "O que esperar do suporte?",
    title: "O que esperar do suporte?",
    content: [
      "A OrbMetrics combina produto e suporte para ajudar você a conectar a operação, interpretar os indicadores e resolver dúvidas sobre o uso da plataforma.",
      "O contato com sellers também orienta a evolução dos fluxos e a prioridade das próximas integrações.",
    ],
  },
];

const SITE_URL = "https://orbmetrics.example";

export const metadata: Metadata = {
  title: "Por que usar a OrbMetrics?",
  description:
    "Entenda se a OrbMetrics faz sentido para sua operação e como a plataforma ajuda sellers de marketplace a crescer com mais clareza.",
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/por-que-usar" },
  openGraph: {
    title: "Por que usar a OrbMetrics?",
    description:
      "Entenda se a OrbMetrics combina com o estágio da sua operação e com as decisões que você precisa tomar.",
    type: "website",
    url: `${SITE_URL}/por-que-usar`,
    siteName: "OrbMetrics",
    locale: "pt_BR",
    images: [
      {
        url: "/lp-hero/img-hero-dark1.png",
        width: 1600,
        height: 917,
        alt: "OrbMetrics — Dashboard para sellers de marketplace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Por que usar a OrbMetrics?",
    description:
      "Entenda se a OrbMetrics combina com o estágio da sua operação e com as decisões que você precisa tomar.",
    images: ["/lp-hero/img-hero-dark1.png"],
  },
};

export default function WhyUsePage() {
  return (
    <div className="orb-public orb-editorial-surface dark min-h-screen overflow-x-clip bg-background text-foreground">
      <Navbar />

      <main className="border-b border-white/[0.07]">
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="max-w-3xl">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.2em] text-violet-200/65">
              Uma escolha informada
            </p>
            <h1 className="text-balance text-4xl font-semibold tracking-[-0.05em] text-white sm:text-6xl sm:leading-[1.02]">
              A OrbMetrics faz sentido para a sua operação?
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-white/52 sm:text-lg">
              Uma visão direta para entender se a OrbMetrics combina com o
              estágio da sua operação e com as decisões que você precisa tomar.
            </p>
          </div>

          <nav
            aria-label="Sumário da página"
            className="mt-14 grid border-y border-white/[0.08] sm:grid-cols-2 lg:mt-20"
          >
            {sections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="group flex min-h-16 items-center justify-between border-b border-white/[0.07] px-1 text-sm font-medium text-white/62 outline-none transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-400 sm:px-5 sm:odd:border-r"
              >
                <span>{section.label}</span>
                <ChevronDown className="h-4 w-4 text-white/25 transition-colors group-hover:text-violet-300" />
              </a>
            ))}
          </nav>

          <div className="mt-12 space-y-0">
            {sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                className="scroll-mt-24 grid gap-5 border-t border-white/[0.08] py-10 sm:grid-cols-[minmax(220px,320px)_minmax(0,1fr)] sm:gap-12 sm:py-14"
              >
                <h2 className="text-2xl font-semibold tracking-[-0.035em] text-white sm:text-3xl">
                  {section.title}
                </h2>
                <div className="max-w-2xl space-y-4 text-base leading-7 text-white/52">
                  {section.content.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                  {section.id === "taxas" ? (
                    <p>
                      <Link
                        href="/pricing"
                        className="rounded-sm font-medium text-violet-300 underline-offset-4 hover:text-violet-200 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                      >
                        Ver página de planos
                      </Link>
                    </p>
                  ) : null}
                </div>
              </section>
            ))}
          </div>
        </section>
      </main>
      <FinalCta headline="Clareza para decidir antes de crescer." sub="Crie sua conta e acompanhe vendas, custos e margem com os seus dados." />
      <Footer />
    </div>
  );
}

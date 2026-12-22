import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { buildGuidesHubJsonLd } from "@/lib/guide-json-ld";
import { GUIDES } from "../../(marketing)/_lib/guides-content";
import { GuideCategoryFilter } from "../../(marketing)/_components/guides/guide-category-filter";
import { FinalCta } from "../../(marketing)/_components/sections/final-cta";

const SITE_URL = "https://orbmetrics.example";

export const metadata: Metadata = {
  title: "Guias para sellers de marketplace — OrbMetrics",
  description:
    "Guias educativos sobre lucro, margem, Product Ads, análise de produtos e gestão de vendas no Mercado Livre. Aprenda e aplique na sua operação.",
  keywords: [
    "guias mercado livre",
    "como calcular lucro marketplace",
    "product ads mercado livre",
    "gestão vendas ml",
    "margem marketplace",
    "OrbMetrics guias",
  ],
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/guias" },
  openGraph: {
    title: "Guias para sellers de marketplace — OrbMetrics",
    description:
      "Aprenda a calcular lucro, controlar campanhas, analisar produtos e sair das planilhas no Mercado Livre.",
    type: "website",
    url: `${SITE_URL}/guias`,
    siteName: "OrbMetrics",
    locale: "pt_BR",
    images: [
      {
        url: "/lp-hero/img-hero-dark1.png",
        width: 1600,
        height: 1067,
        alt: "OrbMetrics — Guias para sellers de marketplace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Guias para sellers de marketplace — OrbMetrics",
    description:
      "Guias educativos sobre lucro, margem, Product Ads e gestão de vendas no Mercado Livre.",
    images: ["/lp-hero/img-hero-dark1.png"],
  },
};

const hubJsonLd = buildGuidesHubJsonLd();

export default function GuidesHubPage() {
  return (
    <>
      <JsonLd data={hubJsonLd} />

      <main className="border-b border-white/[0.07]">
        <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
          <div className="max-w-3xl">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.2em] text-violet-200/65">
              Biblioteca OrbMetrics
            </p>
            <h1 className="text-balance text-4xl font-semibold tracking-[-0.05em] text-white sm:text-6xl sm:leading-[1.02]">
              Decisões melhores começam por entender os números.
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-7 text-white/52 sm:text-lg">
              Conteúdo educativo sobre lucro, margem, anúncios e operação no Mercado
              Livre — com o caminho prático para aplicar na sua loja.
            </p>
          </div>

          <div className="mt-14 sm:mt-20">
            <GuideCategoryFilter guides={GUIDES} />
          </div>
        </section>
      </main>

      <FinalCta
        headline="Aprendeu? Hora de aplicar."
        sub="Conecte sua conta do Mercado Livre e veja lucro, margem e anúncios em um painel atualizado automaticamente."
      />
    </>
  );
}

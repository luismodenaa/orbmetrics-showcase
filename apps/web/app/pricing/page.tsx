import type { Metadata } from "next";
import { Check, X } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { Navbar } from "../(marketing)/_components/navbar";
import { FinalCta } from "../(marketing)/_components/sections/final-cta";
import { Footer } from "../(marketing)/_components/footer";
import { PricingPlansClient } from "./_components/pricing-plans-client";
import { SITE_URL, comparison, orderLimitComparison, getPricingFaqs, getPricingJsonLd } from "./_lib/pricing-data";
import { arePublicPlansV2Available } from "@/lib/server-public-billing-offer";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

export const metadata: Metadata = {
  title: "Planos e Preços — OrbMetrics | Dashboard para sellers de marketplace",
  description:
    "Compare os planos da OrbMetrics e veja os recursos e valores para sua operação de marketplace.",
  keywords: [
    "preços OrbMetrics",
    "planos dashboard marketplace",
    "quanto custa gestão marketplace",
    "plataforma seller mercado livre preço",
    "software vendas marketplace mensalidade",
    "OrbMetrics planos",
  ],
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/pricing" },
  openGraph: {
    title: "Planos e Preços — OrbMetrics",
    description:
      "Compare os planos da OrbMetrics, com renovação mensal ou anual nos planos pagos.",
    type: "website",
    url: `${SITE_URL}/pricing`,
    siteName: "OrbMetrics",
    locale: "pt_BR",
    images: [
      {
        url: "/lp-hero/img-hero-dark1.png",
        width: 1600,
        height: 1067,
        alt: "OrbMetrics — Planos e preços para sellers de marketplace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Planos e Preços — OrbMetrics",
    description:
      "Compare os planos da OrbMetrics, com renovação mensal ou anual nos planos pagos.",
    images: ["/lp-hero/img-hero-dark1.png"],
  },
};

function FeatureCell({ value }: { value: boolean | string }) {
  if (typeof value === "boolean") {
    return value ? (
      <>
        <Check className="mx-auto h-4 w-4 text-emerald-300" aria-hidden />
        <span className="sr-only">Incluído</span>
      </>
    ) : (
      <>
        <X className="mx-auto h-4 w-4 text-white/18" aria-hidden />
        <span className="sr-only">Não incluído</span>
      </>
    );
  }

  return <span className="text-sm text-white/45">{value}</span>;
}

export default async function PricingPage() {
  const plansV2Available = await arePublicPlansV2Available();
  return (
    <div className="orb-public orb-editorial-surface dark min-h-screen overflow-x-clip bg-background text-foreground">
      <JsonLd data={getPricingJsonLd(plansV2Available)} />
      <Navbar />

      <PricingPlansClient plansV2Available={plansV2Available} />

      <section className="mx-auto max-w-5xl px-4 pb-20 sm:px-6 sm:pb-24">
        <h2 className="mb-8 text-center text-2xl font-semibold tracking-[-0.035em] text-white sm:text-3xl">
          Comparativo de planos disponíveis
        </h2>
        <div className="overflow-x-auto rounded-2xl border border-white/[0.09] bg-white/[0.02]">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr className="border-b border-white/[0.09] bg-white/[0.04]">
                <th scope="col" className="px-5 py-4 text-left text-xs font-semibold uppercase tracking-wide text-white/38">
                  Recurso
                </th>
                {plansV2Available && <th scope="col" className="px-4 py-4 text-center text-xs font-semibold uppercase tracking-wide text-white/38">
                  Free
                </th>}
                <th scope="col" className="px-4 py-4 text-center text-xs font-semibold uppercase tracking-wide text-white/38">
                  Start
                </th>
                <th scope="col" className="px-4 py-4 text-center text-xs font-semibold uppercase tracking-wide text-violet-300">
                  Pro
                </th>
                <th scope="col" className="px-4 py-4 text-center text-xs font-semibold uppercase tracking-wide text-white/38">
                  Scale
                </th>
              </tr>
            </thead>
            <tbody>
              {plansV2Available && <tr className="bg-transparent">
                <th scope="row" className="px-5 py-3.5 text-left text-sm font-normal text-white/52">
                  Pedidos por mês
                </th>
                {orderLimitComparison.map(({ plan, value }) => (
                  <td key={plan} className="px-4 py-3 text-center">
                    <FeatureCell value={value} />
                  </td>
                ))}
              </tr>}
              {comparison.map((row, i) => (
                <tr
                  key={row.feature}
                  className={i % 2 === 0 ? "bg-transparent" : "bg-white/[0.018]"}
                >
                  <th scope="row" className="px-5 py-3.5 text-left text-sm font-normal text-white/52">
                    {row.feature}
                  </th>
                  {plansV2Available && <td className="px-4 py-3 text-center">
                    <FeatureCell value={row.free} />
                  </td>}
                  <td className="px-4 py-3 text-center">
                    <FeatureCell value={plansV2Available ? row.start : row.legacyStart} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <FeatureCell value={row.pro} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <FeatureCell value={row.scale} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="border-t border-white/[0.07] bg-white/[0.015] py-20">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <h2 className="mb-8 text-center text-2xl font-semibold tracking-[-0.035em] text-white sm:text-3xl">
            Dúvidas sobre planos
          </h2>
          <Accordion multiple={false} className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {getPricingFaqs(plansV2Available).map((faq, i) => (
              <AccordionItem
                key={faq.q}
                value={`faq-${i}`}
                className="border-0 px-0"
              >
                <AccordionTrigger className="py-5 text-left text-sm font-medium text-white/76 hover:text-white hover:no-underline">
                  {faq.q}
                </AccordionTrigger>
                <AccordionContent className="pb-5 text-sm leading-6 text-white/48">
                  {faq.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      <FinalCta
        headline="Acompanhe os números da sua operação."
        sub="Crie sua conta e conecte seu marketplace para acompanhar vendas, custos e margem."
      />
      <Footer />
    </div>
  );
}

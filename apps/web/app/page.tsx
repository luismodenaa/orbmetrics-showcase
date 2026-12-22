import type { Metadata } from "next";
import { JsonLd } from "@/components/json-ld";
import { landingJsonLdString } from "@/lib/landing-json-ld";
import { arePublicPlansV2Available } from "@/lib/server-public-billing-offer";
import { LandingNavbar } from "./(marketing)/_components/landing-navbar";
import { LandingHero } from "./(marketing)/_components/sections/landing-hero";
import { MarginStory } from "./(marketing)/_components/sections/margin-story";
import { SellerRoutine } from "./(marketing)/_components/sections/seller-routine";
import { ProductScenes } from "./(marketing)/_components/sections/product-scenes";
import { HumanSupport } from "./(marketing)/_components/sections/human-support";
import { SellerJourney } from "./(marketing)/_components/sections/seller-journey";
import { MobileStore } from "./(marketing)/_components/sections/mobile-store";
import { PricingCards } from "./(marketing)/_components/sections/pricing-cards";
import { FaqAccordion } from "./(marketing)/_components/sections/faq-accordion";
import { LandingFinalCta } from "./(marketing)/_components/sections/landing-final-cta";
import { LandingFooter } from "./(marketing)/_components/landing-footer";
import { LandingAnalytics } from "./(marketing)/_components/landing-analytics";

const SITE_URL = "https://orbmetrics.example";

export const metadata: Metadata = {
  title: "OrbMetrics | Lucro e margem real para sellers de marketplace",
  description:
    "Cruze vendas, taxas, frete, CMV e Ads para enxergar o lucro real da sua operação no Mercado Livre e na Shopee.",
  keywords: [
    "dashboard marketplace",
    "gestão marketplace",
    "controle vendas mercado livre",
    "lucro marketplace",
    "gestão anúncios marketplace",
    "métricas marketplace",
    "campanhas mercado livre",
    "faturamento marketplace",
    "OrbMetrics",
  ],
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "/" },
  openGraph: {
    title: "OrbMetrics | Veja o lucro real da sua operação",
    description:
      "Vendas, taxas, frete, CMV e Ads em uma leitura clara de margem para sellers de marketplace.",
    type: "website",
    url: SITE_URL,
    siteName: "OrbMetrics",
    locale: "pt_BR",
    images: [
      {
        url: "/lp-hero/img-hero-dark1.png",
        width: 1600,
        height: 1067,
        alt: "OrbMetrics, dashboard unificada para vendedores de marketplace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "OrbMetrics | Lucro, anúncios e produtos em um só painel",
    description:
      "Centralize vendas, lucro e anúncios em uma dashboard unificada.",
    images: ["/lp-hero/img-hero-dark1.png"],
  },
};

export default async function LandingPage() {
  const plansV2Available = await arePublicPlansV2Available();
  return (
    <>
      <JsonLd data={landingJsonLdString} />
      <LandingAnalytics />
      <div className="orb-landing dark min-h-screen overflow-x-clip bg-background text-foreground">
        <LandingNavbar />
        <main>
          <LandingHero plansV2Available={plansV2Available} />
          <MarginStory />
          <SellerRoutine />
          <ProductScenes />
          <HumanSupport />
          <SellerJourney />
          <MobileStore />
          <PricingCards plansV2Available={plansV2Available} />
          <FaqAccordion />
          <LandingFinalCta />
        </main>
        <LandingFooter />
      </div>
    </>
  );
}

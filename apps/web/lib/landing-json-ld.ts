/** Conteúdo exato do `<script type="application/ld+json">` da home — se mudar, atualize `LANDING_JSON_LD_SCRIPT_HASH` em `security-headers.ts`. */
const SITE_URL = "https://orbmetrics.example";

export const landingJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "OrbMetrics",
      legalName: "OrbMetrics Tecnologia e Soluções",
      url: SITE_URL,
      taxID: "57.510.276/0001-37",
      description:
        "Plataforma SaaS de gestão para vendedores de múltiplos marketplaces.",
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE_URL}/#software`,
      name: "OrbMetrics",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: SITE_URL,
      description:
        "Dashboard unificada para sellers de marketplace. Gerencie faturamento, lucro, anúncios e promoções em um só lugar.",
      offers: {
        "@type": "Offer",
        price: "49.90",
        priceCurrency: "BRL",
        description:
          "Crie sua conta sem cartão. Consulte a página de planos para conhecer as opções disponíveis.",
      },
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "OrbMetrics",
      publisher: { "@id": `${SITE_URL}/#organization` },
      inLanguage: "pt-BR",
    },
    {
      "@type": "FAQPage",
      "@id": `${SITE_URL}/#faq`,
      mainEntity: [
        {
          "@type": "Question",
          name: "Qual a diferença do OrbMetrics para o painel nativo do Mercado Livre?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "O painel nativo do Mercado Livre mostra dados isolados de uma conta, sem cruzar custos, taxas e frete. O OrbMetrics une vendas, CMV, taxas do marketplace, custo de frete e anúncios em uma leitura consolidada. Assim, você acompanha margem real e comparativos de período no mesmo contexto.",
          },
        },
        {
          "@type": "Question",
          name: "Como o OrbMetrics calcula a margem real das vendas?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "O OrbMetrics organiza o CMV cadastrado pelo seller, as taxas do marketplace, os custos de frete e os impostos para calcular o lucro líquido real por produto e por período. Tudo é atualizado automaticamente conforme os pedidos chegam, sem soma manual.",
          },
        },
        {
          "@type": "Question",
          name: "Dá para usar o OrbMetrics com mais de uma conta de marketplace?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Sim. O OrbMetrics foi construído para multi-contas. Você pode conectar mais de uma conta do Mercado Livre ou da Shopee e ter uma visão consolidada ou separada da operação de cada uma.",
          },
        },
        {
          "@type": "Question",
          name: "Preciso informar cartão para criar uma conta?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Você pode criar sua conta sem cartão. Consulte a página de planos para ver as opções disponíveis e escolher a que atende à sua operação.",
          },
        },
        {
          "@type": "Question",
          name: "Quais marketplaces são suportados?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Hoje as integrações ativas são Mercado Livre e Shopee. Amazon, Shein e TikTok Shop seguem no roadmap e ainda não estão disponíveis para conexão.",
          },
        },
        {
          "@type": "Question",
          name: "Preciso instalar alguma coisa?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Não. O OrbMetrics é uma plataforma web. Basta criar sua conta, conectar seu marketplace e acompanhar sua operação pelo navegador.",
          },
        },
      ],
    },
  ],
} as const;

export const landingJsonLdString = JSON.stringify(landingJsonLd);

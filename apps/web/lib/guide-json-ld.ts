import type { Guide } from "@/app/(marketing)/_lib/guides-content";
import { GUIDES } from "@/app/(marketing)/_lib/guides-content";

const SITE_URL = "https://orbmetrics.example";

export function buildGuideArticleJsonLd(guide: Guide) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${SITE_URL}/guias/${guide.slug}/#article`,
        headline: guide.title,
        description: guide.description,
        datePublished: guide.publishedAt,
        dateModified: guide.updatedAt,
        inLanguage: "pt-BR",
        author: {
          "@type": "Organization",
          name: "OrbMetrics",
          url: SITE_URL,
        },
        publisher: {
          "@type": "Organization",
          name: "OrbMetrics",
          url: SITE_URL,
        },
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": `${SITE_URL}/guias/${guide.slug}`,
        },
        image: (() => {
          const orbBlock = guide.sections
            .flatMap((s) => s.blocks)
            .find((b) => b.type === "orbmetrics");
          if (orbBlock?.type === "orbmetrics" && orbBlock.screenshot?.light) {
            return `${SITE_URL}${orbBlock.screenshot.light}`;
          }
          return `${SITE_URL}/lp-hero/img-hero-dark1.png`;
        })(),
      },
      {
        "@type": "BreadcrumbList",
        "@id": `${SITE_URL}/guias/${guide.slug}/#breadcrumb`,
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: SITE_URL,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Guias",
            item: `${SITE_URL}/guias`,
          },
          {
            "@type": "ListItem",
            position: 3,
            name: guide.title,
            item: `${SITE_URL}/guias/${guide.slug}`,
          },
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/guias/${guide.slug}/#faq`,
        mainEntity: guide.faq.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: {
            "@type": "Answer",
            text: item.a,
          },
        })),
      },
    ],
  };
}

export function buildGuidesHubJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${SITE_URL}/guias/#collection`,
        name: "Guias para sellers de marketplace",
        description:
          "Guias educativos sobre lucro, margem, Product Ads, análise de produtos e gestão de vendas no Mercado Livre.",
        url: `${SITE_URL}/guias`,
        inLanguage: "pt-BR",
        publisher: {
          "@type": "Organization",
          name: "OrbMetrics",
          url: SITE_URL,
        },
      },
      {
        "@type": "ItemList",
        "@id": `${SITE_URL}/guias/#itemlist`,
        itemListElement: GUIDES.map((guide, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: guide.title,
          url: `${SITE_URL}/guias/${guide.slug}`,
        })),
      },
    ],
  };
}

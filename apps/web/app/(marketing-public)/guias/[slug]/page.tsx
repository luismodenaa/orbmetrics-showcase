import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Clock } from "lucide-react";
import { JsonLd } from "@/components/json-ld";
import { buildGuideArticleJsonLd } from "@/lib/guide-json-ld";
import {
  getAllGuideSlugs,
  getGuideBySlug,
  getRelatedGuides,
  GUIDE_CATEGORY_LABELS,
} from "../../../(marketing)/_lib/guides-content";
import { GuideBreadcrumb } from "../../../(marketing)/_components/guides/guide-breadcrumb";
import { GuideToc } from "../../../(marketing)/_components/guides/guide-toc";
import { GuideSectionRenderer } from "../../../(marketing)/_components/guides/guide-section-renderer";
import { GuideFaq } from "../../../(marketing)/_components/guides/guide-faq";
import { GuideRelated } from "../../../(marketing)/_components/guides/guide-related";
import { FinalCta } from "../../../(marketing)/_components/sections/final-cta";

const SITE_URL = "https://orbmetrics.example";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export function generateStaticParams() {
  return getAllGuideSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);

  if (!guide) {
    return { title: "Guia não encontrado — OrbMetrics" };
  }

  return {
    title: `${guide.title} — OrbMetrics`,
    description: guide.description,
    keywords: guide.keywords,
    metadataBase: new URL(SITE_URL),
    alternates: { canonical: `/guias/${guide.slug}` },
    openGraph: {
      title: guide.title,
      description: guide.description,
      type: "article",
      url: `${SITE_URL}/guias/${guide.slug}`,
      siteName: "OrbMetrics",
      locale: "pt_BR",
      publishedTime: guide.publishedAt,
      modifiedTime: guide.updatedAt,
      images: [
        {
          url: "/lp-hero/img-hero-dark1.png",
          width: 1600,
          height: 1067,
          alt: guide.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: guide.title,
      description: guide.description,
      images: ["/lp-hero/img-hero-dark1.png"],
    },
  };
}

export default async function GuideArticlePage({ params }: PageProps) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);

  if (!guide) {
    notFound();
  }

  const related = getRelatedGuides(guide.relatedSlugs);
  const jsonLd = buildGuideArticleJsonLd(guide);

  return (
    <>
      <JsonLd data={jsonLd} />

      <main className="border-b border-white/[0.07]">
        <article className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-16 lg:px-8">
          <GuideBreadcrumb title={guide.title} />

          <header className="mb-12 max-w-4xl sm:mb-16">
            <div className="mb-5 flex flex-wrap items-center gap-3 text-sm text-white/38">
              <span className="rounded-full border border-violet-300/15 bg-violet-300/[0.07] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-violet-200/75">
                {GUIDE_CATEGORY_LABELS[guide.category]}
              </span>
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" aria-hidden />
                {guide.readTimeMin} min de leitura
              </span>
            </div>

            <h1 className="text-balance text-4xl font-semibold leading-[1.04] tracking-[-0.05em] text-white sm:text-5xl lg:text-6xl">
              {guide.title}
            </h1>

            <div className="mt-8 max-w-3xl rounded-2xl border border-violet-300/15 bg-violet-300/[0.055] px-5 py-5 sm:px-6">
              <p className="text-base leading-7 text-white/72">
                {guide.directAnswer}
              </p>
            </div>
          </header>

          <div className="grid gap-10 lg:grid-cols-[250px_minmax(0,720px)] lg:justify-between lg:gap-16">
            <GuideToc sections={guide.sections} />

            <div className="min-w-0 space-y-12">
              {guide.sections.map((section) => (
                <section key={section.id} id={section.id} className="scroll-mt-28">
                  <h2 className="mb-5 text-2xl font-semibold tracking-[-0.035em] text-white sm:text-3xl">
                    {section.title}
                  </h2>
                  <GuideSectionRenderer blocks={section.blocks} />
                </section>
              ))}

              <GuideFaq items={guide.faq} />
            </div>
          </div>
        </article>
      </main>

      <GuideRelated guides={related} />

      <FinalCta headline={guide.cta.headline} sub={guide.cta.sub} />
    </>
  );
}

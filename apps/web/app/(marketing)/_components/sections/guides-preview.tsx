import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnimatedSection } from "../ui/animated-section";
import { SectionHeader } from "../ui/section-header";
import { GuideCard } from "../guides/guide-card";
import { getGuideBySlug } from "../../_lib/guides-content";

const FEATURED_GUIDE_SLUGS = [
  "glossario-metricas-marketing-marketplace",
  "como-calcular-lucro-mercado-livre",
  "como-controlar-campanhas-product-ads",
] as const;

export function GuidesPreview() {
  const featured = FEATURED_GUIDE_SLUGS.map((slug) => getGuideBySlug(slug)).filter(
    (guide): guide is NonNullable<typeof guide> => guide !== undefined,
  );

  return (
    <AnimatedSection className="border-t border-border/60 bg-muted/25 py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionHeader
          eyebrow="Recursos"
          title="Aprenda com nossos guias"
          description="Conteúdo educativo sobre lucro, margem, Product Ads e operação no Mercado Livre — escrito para sellers que querem decidir com clareza."
        />

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {featured.map((guide) => (
            <GuideCard key={guide.slug} guide={guide} />
          ))}
        </div>

        <div className="mt-10 flex justify-center">
          <Link href="/guias">
            <Button variant="outline" size="lg">
              Ver todos os guias
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </div>
    </AnimatedSection>
  );
}

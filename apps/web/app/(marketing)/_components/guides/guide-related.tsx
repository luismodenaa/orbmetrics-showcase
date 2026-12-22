import type { Guide } from "../../_lib/guides-content";
import { GuideCard } from "./guide-card";

type GuideRelatedProps = {
  guides: Guide[];
};

export function GuideRelated({ guides }: GuideRelatedProps) {
  if (guides.length === 0) return null;

  return (
    <section aria-labelledby="related-guides-heading" className="border-t border-white/[0.07] py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2
          id="related-guides-heading"
          className="mb-8 text-2xl font-semibold tracking-[-0.035em] text-white sm:text-3xl"
        >
          Leia também
        </h2>
        <div className="grid gap-5 sm:grid-cols-2">
          {guides.map((guide) => (
            <GuideCard key={guide.slug} guide={guide} />
          ))}
        </div>
      </div>
    </section>
  );
}

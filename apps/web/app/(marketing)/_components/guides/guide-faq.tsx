import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

type GuideFaqProps = {
  items: { q: string; a: string }[];
};

export function GuideFaq({ items }: GuideFaqProps) {
  return (
    <section aria-labelledby="guide-faq-heading">
      <h2
        id="guide-faq-heading"
        className="mb-5 text-2xl font-semibold tracking-[-0.035em] text-white sm:text-3xl"
      >
        Perguntas frequentes
      </h2>
      <div className="overflow-hidden rounded-2xl border border-white/[0.09] bg-white/[0.025] p-2 sm:p-3">
        <Accordion multiple={false} className="divide-y divide-white/[0.08]">
          {items.map((faq, i) => (
            <AccordionItem
              key={faq.q}
              value={`faq-${i}`}
              className="border-0 px-2 data-open:bg-white/[0.025] sm:px-3"
            >
              <AccordionTrigger className="rounded-lg py-4 text-left text-sm font-medium text-white/78 hover:text-white hover:no-underline sm:py-5">
                {faq.q}
              </AccordionTrigger>
              <AccordionContent className="pb-4 text-sm leading-6 text-white/48 sm:pb-5">
                {faq.a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

import Link from "next/link";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { FAQ_ITEMS } from "../../_lib/landing-content";

const FEATURED_QUESTIONS = new Set([
  "Qual a diferença do OrbMetrics para o painel nativo do Mercado Livre?",
  "Como o OrbMetrics calcula a margem real das vendas?",
  "Dá para usar o OrbMetrics com mais de uma conta de marketplace?",
  "Preciso informar cartão para criar uma conta?",
  "Quais marketplaces são suportados?",
  "Preciso instalar alguma coisa?",
]);

export function FaqAccordion() {
  const faqItems = FAQ_ITEMS.filter((faq) => FEATURED_QUESTIONS.has(faq.q));

  return (
    <section id="faq" className="scroll-mt-20 border-b border-white/[0.07] py-24 sm:py-32">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 sm:px-6 lg:grid-cols-[0.72fr_1.28fr] lg:gap-20 lg:px-8">
        <div>
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.04em] text-white sm:text-5xl sm:leading-[1.05]">
            O que você precisa saber antes de conectar sua operação.
          </h2>
          <p className="mt-5 max-w-xl text-base leading-7 text-white/52">
            Respostas sobre integração, cálculo de margem, cadastro e uso com múltiplas contas.
          </p>
          <Link href="/guias" className="mt-7 inline-flex min-h-11 items-center text-sm font-medium text-violet-200 transition-colors hover:text-white">
            Consultar guias da OrbMetrics
          </Link>
        </div>

        <Accordion multiple={false} className="border-t border-white/[0.09]">
          {faqItems.map((faq, index) => (
            <AccordionItem key={faq.q} value={`item-${index}`} className="border-white/[0.09]">
              <AccordionTrigger className="rounded-none py-5 text-left text-base font-medium leading-6 text-white/82 hover:no-underline sm:py-6">
                {faq.q}
              </AccordionTrigger>
              <AccordionContent className="max-w-2xl pb-6 text-sm leading-7 text-white/48">
                <p>{faq.a}</p>
                {faq.guideSlug ? (
                  <p className="mt-3">
                    <Link href={`/guias/${faq.guideSlug}`} className="font-medium text-violet-200 underline-offset-4 hover:underline">
                      Leia o guia completo
                    </Link>
                  </p>
                ) : null}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

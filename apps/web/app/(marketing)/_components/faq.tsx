import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

const faqs = [
  {
    q: "Qual a diferença do OrbMetrics para o painel nativo do Mercado Livre?",
    a: "O painel nativo do Mercado Livre mostra dados isolados de uma conta, sem cruzar custos, taxas e frete. O OrbMetrics une vendas, CMV, taxas do marketplace, custo de frete e anúncios em uma leitura consolidada — entregando margem real e comparativos de período que o painel nativo não oferece.",
  },
  {
    q: "Como o OrbMetrics calcula a margem real das vendas?",
    a: "O OrbMetrics organiza o CMV cadastrado pelo seller, as taxas do marketplace, os custos de frete e os impostos para calcular o lucro líquido real por produto e por período. Sem planilha, sem soma manual — tudo atualizado automaticamente conforme os pedidos chegam.",
  },
  {
    q: "Dá para usar o OrbMetrics com mais de uma conta de marketplace?",
    a: "Sim. O OrbMetrics foi construído para multi-contas. Você pode conectar mais de uma conta do Mercado Livre ou da Shopee e ter uma visão consolidada ou separada da operação de cada uma.",
  },
  {
    q: "O OrbMetrics substitui as planilhas de controle de vendas?",
    a: "Sim. O objetivo central do OrbMetrics é eliminar a dependência de planilhas para controle de vendas, margem, anúncios e rentabilidade. Os dados chegam diretamente do marketplace e ficam organizados em um painel atualizado automaticamente.",
  },
  {
    q: "O OrbMetrics está em beta?",
    a: "Sim. O OrbMetrics está em beta com acesso aberto por um curto período. Essa fase acelera a entrada de novos sellers e, depois dela, a contratação segue os planos pagos da plataforma.",
  },
  {
    q: "Depois o acesso será pago?",
    a: "Sim. O beta serve como fase de abertura comercial. Após esse período, o acesso passa a seguir os planos Start, Pro e Scale normalmente.",
  },
  {
    q: "Quais marketplaces são suportados?",
    a: "Hoje as integrações ativas são Mercado Livre e Shopee. Amazon, Shein e TikTok Shop seguem no roadmap e ainda não estão disponíveis para conexão.",
  },
  {
    q: "Consigo acompanhar vendas e anúncios no mesmo lugar?",
    a: "Sim. Esse é um dos diferenciais do OrbMetrics: unir operação, rentabilidade, anúncios, ranking e leitura de produtos no mesmo contexto — sem precisar alternar entre ferramentas.",
  },
  {
    q: "Preciso instalar alguma coisa?",
    a: "Não. O OrbMetrics é uma plataforma web. Basta criar sua conta, conectar seu marketplace e acompanhar sua operação pelo navegador.",
  },
];

export function Faq() {
  return (
    <section id="faq" className="border-t border-border/60 bg-background py-20 sm:py-24">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <div className="mb-12 text-center">
          <p className="mb-3 text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase">
            FAQ
          </p>
          <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Dúvidas frequentes
          </h2>
        </div>
        <Accordion multiple={false} className="divide-y divide-border border-y border-border">
          {faqs.map((faq, i) => (
            <AccordionItem
              key={faq.q}
              value={`item-${i}`}
              className="border-0 px-0 data-open:bg-transparent"
            >
              <AccordionTrigger className="py-5 text-left text-sm font-medium text-foreground hover:no-underline">
                {faq.q}
              </AccordionTrigger>
              <AccordionContent className="pb-5 text-sm leading-relaxed text-muted-foreground">
                {faq.a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </section>
  );
}

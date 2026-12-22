import { SalesAnalysisPreview } from "./sales-analysis-preview";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { LandingCtaLink } from "../landing-cta-link";

function ShippingPreview() {
  return (
    <figure className="rounded-xl border border-border bg-card p-5 sm:p-7" aria-label="Exemplo de alteração confirmada no custo de frete">
      <div className="flex items-start justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="text-sm font-semibold text-foreground">Alteração de frete</p>
          <p className="mt-1 text-sm text-muted-foreground">Mercado Livre · custo real por venda</p>
        </div>
        <span className="text-sm font-medium text-warning">Aumento confirmado</span>
      </div>
      <div className="grid grid-cols-2 gap-4 py-6">
        <div>
          <p className="text-sm text-muted-foreground">Custo anterior</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">R$ 17,90</p>
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Novo custo</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-warning">R$ 21,90</p>
        </div>
      </div>
      <figcaption className="flex flex-col gap-1 border-t border-border pt-5 sm:flex-row sm:items-end sm:justify-between">
        <span className="text-sm text-muted-foreground">Impacto mensal estimado<br /><span className="text-xs">R$ 4,00 × 80 vendas/mês</span></span>
        <strong className="text-2xl font-semibold tabular-nums text-foreground">R$ 320,00</strong>
      </figcaption>
    </figure>
  );
}

function AdsPreview() {
  const metrics = [
    { label: "ROAS", value: "4,2x", goal: null },
    { label: "ACOS", value: "23,8%", goal: "Meta ≤25%" },
    { label: "TACOS", value: "8,1%", goal: "Meta ≤10%" },
  ];

  return (
    <figure className="rounded-xl border border-border bg-card p-5 sm:p-7" aria-label="Exemplo de análise de campanha de publicidade">
      <figcaption className="border-b border-border pb-5">
        <p className="text-sm font-semibold text-foreground">Visão de publicidade</p>
        <p className="mt-1 text-sm text-muted-foreground">Dados consolidados até ontem</p>
      </figcaption>
      <div className="grid grid-cols-3 divide-x divide-border py-6">
        {metrics.map(({ label, value, goal }) => (
          <div key={label} className="px-3 first:pl-0 last:pr-0 sm:px-5">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-2 text-xl font-semibold tabular-nums text-foreground sm:text-2xl">{value}</p>
            {goal ? <p className="mt-1 text-xs text-muted-foreground">{goal}</p> : null}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5">
        <span className="text-sm text-muted-foreground">Campanha Acessórios · margem após Ads</span>
        <strong className="text-lg font-semibold tabular-nums text-success">R$ 1.120,00</strong>
      </div>
    </figure>
  );
}

function PromotionsPreview() {
  return (
    <figure className="rounded-xl border border-border bg-card p-5 sm:p-7" aria-label="Exemplo de prévia de margem e resultado de promoção">
      <figcaption className="border-b border-border pb-5">
        <p className="text-sm font-semibold text-foreground">Antes de criar a promoção</p>
        <p className="mt-1 text-sm text-muted-foreground">Preço e margem antes de confirmar</p>
      </figcaption>
      <div className="flex flex-wrap items-center justify-between gap-4 py-6">
        <div>
          <p className="text-sm text-muted-foreground">Preço atual → promocional</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-foreground">R$ 120,00 → R$ 108,00</p>
        </div>
        <div className="sm:text-right">
          <p className="text-sm text-muted-foreground">Margem estimada</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-success">20,4%</p>
          <p className="mt-1 text-xs text-muted-foreground">Mínima definida: 18%</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5">
        <span className="text-sm text-muted-foreground">Depois: produto mais vendido na promoção</span>
        <span className="text-sm font-medium tabular-nums text-foreground">Kit organizador · 42 unidades</span>
      </div>
    </figure>
  );
}

const SCENES = [
  {
    title: "O frete mudou. Veja o efeito no mês.",
    description: "No Mercado Livre, acompanhe mudanças confirmadas no custo real de frete e estime o impacto mensal antes que ele passe despercebido.",
    location: "shipping_scene",
    preview: <ShippingPreview />,
  },
  {
    title: "A campanha vende. Ela deixa margem?",
    description: "Defina metas de ACOS por campanha e TACOS por conta. Compare o resultado com ROAS e margem após Ads.",
    location: "ads_scene",
    preview: <AdsPreview />,
  },
  {
    title: "Dê desconto com a margem à vista.",
    description: "No Mercado Livre, duplique uma campanha anterior ou monte uma nova com seleção em lote. Revise preço e margem antes de enviar; depois, veja os mais vendidos.",
    location: "promotions_scene",
    preview: <PromotionsPreview />,
  },
  {
    title: "Priorize os produtos que dão lucro.",
    description: "Veja o resultado de cada produto depois de taxas, imposto, frete, CMV e Ads. Saiba onde ajustar antes de vender mais.",
    location: "sales_analysis_scene",
    preview: <SalesAnalysisPreview />,
  },
];

export function ProductScenes() {
  return (
    <section className="border-b border-border py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.04em] text-foreground sm:text-5xl sm:leading-[1.05]">
            Decisões que mudam o resultado.
          </h2>
          <p className="mt-5 max-w-2xl text-pretty text-base leading-7 text-muted-foreground sm:text-lg">
            Do frete ao lucro por produto, veja onde agir para melhorar o resultado.
          </p>
        </div>

        <div className="mt-4 divide-y divide-border border-y border-border">
          {SCENES.map(({ title, description, location, preview }, index) => (
            <article key={title} id={location} className="scroll-mt-24 grid gap-8 py-12 lg:grid-cols-2 lg:items-center lg:gap-16 lg:py-16">
              <div className={cn(index % 2 === 1 && "lg:order-2")}>
                <h3 className="max-w-lg text-2xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl sm:leading-[1.08]">{title}</h3>
                <p className="mt-4 max-w-lg text-base leading-7 text-muted-foreground">{description}</p>
                <LandingCtaLink
                  href="/register"
                  cta="free_trial"
                  location={location}
                  className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Acompanhar meus dados
                  <ArrowUpRight className="size-4" aria-hidden />
                </LandingCtaLink>
              </div>
              <div className={cn(index % 2 === 1 && "lg:order-1")}>{preview}</div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

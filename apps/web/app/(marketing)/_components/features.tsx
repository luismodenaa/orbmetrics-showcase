"use client";

const features = [
  {
    title: "Dashboard unificada",
    desc: "Acompanhe faturamento, pedidos, margem e saúde da operação em um único painel.",
  },
  {
    title: "Análise de vendas",
    desc: "Leia períodos, produtos, contas e tendências sem depender de relatórios fragmentados.",
  },
  {
    title: "Análise de produtos",
    desc: "Descubra quais SKUs puxam resultado, quais drenam margem e onde vale concentrar estoque.",
  },
  {
    title: "Métricas de anúncios e campanhas",
    desc: "Veja cliques, impressões, CTR, conversão e rentabilidade dos anúncios e campanhas com contexto real de negócio.",
  },
  {
    title: "Gestão de custos",
    desc: "Centralize CMV, taxas, frete e impacto na margem para entender o lucro real da operação.",
  },
  {
    title: "Central de promoções",
    desc: "Integre anúncios, replique campanhas vencedoras e acompanhe lucro e ROI. Cupons e carrinhos abandonados ampliam a receita.",
  },
];

export function Features() {
  return (
    <section id="modulos" className="border-t border-border/60 bg-background py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mx-auto mb-14 max-w-3xl text-center">
          <p className="mb-3 text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase">
            Módulos principais
          </p>
          <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Tudo o que você precisa para dominar sua operação de marketplace
          </h2>
          <p className="mt-4 leading-relaxed text-muted-foreground">
            O OrbMetrics foi desenhado para unir operação comercial,
            rentabilidade, anúncios e leitura estratégica em uma experiência só.
          </p>
        </div>

        <div className="mx-auto max-w-3xl divide-y divide-border border-y border-border">
          {features.map((feature, i) => (
            <div
              key={feature.title}
              className="grid gap-4 py-8 sm:grid-cols-[auto_1fr] sm:gap-8 sm:py-9"
            >
              <span className="font-mono text-sm tabular-nums text-muted-foreground">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="text-lg font-semibold text-foreground">
                  {feature.title}
                </h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">
                  {feature.desc}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

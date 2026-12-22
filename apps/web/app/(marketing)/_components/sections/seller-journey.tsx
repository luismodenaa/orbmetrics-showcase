const STAGES = [
  {
    stage: "Iniciante",
    title: "Comece pelos números.",
    description: "Quem entende os números desde o início cresce de forma saudável e sustentável.",
  },
  {
    stage: "Intermediário",
    title: "O negócio cresceu. A gestão tem que crescer junto.",
    description: "Mais pedidos, mais anúncios e mais campanhas pedem mais controle.",
  },
  {
    stage: "Avançado",
    title: "Nesse tamanho, errar custa caro.",
    description: "Uma promoção mal calculada ou uma campanha fora da linha vira prejuízo em escala.",
  },
] as const;

export function SellerJourney() {
  return (
    <section id="fases" aria-labelledby="fases-titulo" className="scroll-mt-20 border-b border-border py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <h2 id="fases-titulo" className="text-balance text-3xl font-semibold tracking-[-0.04em] text-foreground sm:text-5xl sm:leading-[1.05]">
            Em qualquer fase, a OrbMetrics vai junto.
          </h2>
        </div>
        <ol className="mt-12 grid gap-8 md:grid-cols-3 md:gap-10">
          {STAGES.map(({ stage, title, description }) => (
            <li key={stage} className="border-t border-border pt-5">
              <p className="text-sm font-semibold text-primary">{stage}</p>
              <h3 className="mt-4 text-balance text-xl font-semibold tracking-[-0.025em] text-foreground sm:text-2xl">{title}</h3>
              <p className="mt-3 max-w-sm text-base leading-7 text-muted-foreground">{description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

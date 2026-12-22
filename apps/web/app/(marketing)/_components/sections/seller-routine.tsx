const STEPS = [
  {
    title: "Crie sua conta",
    description: "Faça seu cadastro sem informar cartão.",
  },
  {
    title: "Conecte sua operação",
    description: "Autorize sua conta do Mercado Livre ou da Shopee e informe os custos dos produtos.",
  },
  {
    title: "Veja o que sobra",
    description: "Acompanhe vendas, custos e margem para decidir com os seus dados.",
  },
];

export function SellerRoutine() {
  return (
    <section className="border-b border-border py-16 sm:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.04em] text-foreground sm:text-4xl">
            Comece com os seus dados.
          </h2>
          <p className="mt-4 text-base leading-7 text-muted-foreground">
            Em poucos passos, a leitura da operação sai do exemplo e passa a mostrar a sua conta.
          </p>
        </div>
        <ol className="mt-10 grid gap-7 md:grid-cols-3 md:gap-10">
          {STEPS.map(({ title, description }, index) => (
            <li key={title} className="border-t border-border pt-5">
              <span className="text-sm font-semibold tabular-nums text-primary">{index + 1}</span>
              <h3 className="mt-4 text-lg font-semibold text-foreground">{title}</h3>
              <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

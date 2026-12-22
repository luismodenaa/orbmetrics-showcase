export function RevenueForecastErrorState({ status }: { status: number | null }) {
  return (
    <section className="rounded-xl border border-border bg-card p-6" role="alert">
      <h2 className="text-base font-semibold text-foreground">
        {status === 403 ? "Faturamento indisponível para esta função" :
          status === 400 ? "Filtros inválidos" : "Não foi possível carregar a previsão"}
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {status === 403 ? "Peça ao dono da conta acesso à métrica de faturamento." :
          "Revise os filtros ou tente novamente em instantes."}
      </p>
    </section>
  );
}

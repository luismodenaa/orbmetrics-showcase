import { Check } from "lucide-react";

const COMPARISON = [
  { market: "Dúvida? Abre um ticket.", orbmetrics: "Reunião ao vivo, com a explicação na sua tela." },
  { market: "Quem responde é um robô.", orbmetrics: "Quem responde é uma pessoa." },
  { market: "“Aguarde 48 horas.”", orbmetrics: "Resposta na hora, em horário comercial." },
  { market: "Você aprende sozinho.", orbmetrics: "Todo mês, um webinar com as atualizações do mercado de e-commerce." },
  { market: "Você é mais um.", orbmetrics: "No plano Scale, um gerente de contas que conhece a sua operação." },
] as const;

export function HumanSupport() {
  return (
    <section id="suporte" aria-labelledby="suporte-titulo" className="scroll-mt-20 border-b border-border py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <h2 id="suporte-titulo" className="text-balance text-3xl font-semibold tracking-[-0.04em] text-foreground sm:text-5xl sm:leading-[1.05]">
            Do número à decisão, com a gente do lado.
          </h2>
          <p className="mt-5 max-w-2xl text-pretty text-base leading-7 text-muted-foreground sm:text-lg">
            Você conhece o padrão: assina a ferramenta e vira um número de cadastro.
          </p>
        </div>

        <table className="mt-12 w-full max-w-4xl border-collapse text-left">
          <caption className="sr-only">Atendimento no padrão do mercado comparado ao da OrbMetrics</caption>
          <thead>
            <tr>
              <th scope="col" className="w-1/2 pb-4 pr-4 text-sm font-medium text-muted-foreground sm:pr-8">
                No padrão do mercado
              </th>
              <th scope="col" className="w-1/2 pb-4 text-sm font-semibold text-foreground">
                Na OrbMetrics
              </th>
            </tr>
          </thead>
          <tbody>
            {COMPARISON.map(({ market, orbmetrics }) => (
              <tr key={market} className="border-t border-border">
                <td className="py-5 pr-4 align-top text-base leading-7 text-muted-foreground sm:py-6 sm:pr-8 sm:text-lg">{market}</td>
                <td className="py-5 align-top text-base font-medium leading-7 text-foreground sm:py-6 sm:text-lg">
                  <span className="flex items-start gap-3">
                    <Check className="mt-1.5 size-4 shrink-0 text-primary" aria-hidden />
                    <span>{orbmetrics}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

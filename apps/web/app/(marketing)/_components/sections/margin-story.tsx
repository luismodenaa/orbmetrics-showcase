import { ArrowDown, CircleCheck, TrendingUp } from "lucide-react";

const COSTS = [
  { label: "Taxas do marketplace", value: "R$ 18.200" },
  { label: "Frete", value: "R$ 9.840" },
  { label: "CMV e impostos", value: "R$ 49.280" },
  { label: "Investimento em Ads", value: "R$ 6.720" },
];

export function MarginStory() {
  return (
    <section id="margem" className="scroll-mt-20 border-b border-white/[0.07] py-24 sm:py-32">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <h2 className="text-balance text-3xl font-semibold tracking-[-0.04em] text-white sm:text-5xl sm:leading-[1.05]">
            Faturamento é só o começo da conta.
          </h2>
          <p className="mt-5 max-w-2xl text-pretty text-base leading-7 text-white/55 sm:text-lg">
            A OrbMetrics organiza cada custo que existe entre a venda e o resultado,
            para você saber quanto realmente ficou na operação.
          </p>
        </div>

        <div className="mt-14 grid gap-10 lg:grid-cols-[0.72fr_1.28fr] lg:items-center lg:gap-16">
          <div>
            <p className="text-[clamp(4.2rem,9vw,8.5rem)] font-semibold leading-none tracking-[-0.07em] text-white">
              35,2<span className="text-[0.42em] text-violet-300">%</span>
            </p>
            <p className="mt-4 max-w-sm text-lg font-medium text-white/78">
              margem após Ads no período
            </p>
            <p className="mt-3 max-w-md text-sm leading-6 text-white/42">
              Exemplo ilustrativo que considera taxas, frete, custo do produto, impostos e mídia.
            </p>
            <div className="mt-8 flex items-start gap-3 border-t border-white/[0.08] pt-6">
              <TrendingUp className="mt-0.5 size-5 shrink-0 text-emerald-300" aria-hidden />
              <p className="text-sm leading-6 text-white/52">
                Compare períodos fechados e descubra se o crescimento de vendas também aumentou o resultado.
              </p>
            </div>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0b0b0e] p-5 shadow-[0_22px_70px_-38px_rgba(82,48,180,0.5)] sm:p-7">
            <div className="flex items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
              <div>
                <p className="text-xs text-white/38">Faturamento bruto</p>
                <p className="mt-2 text-3xl font-semibold tabular-nums tracking-[-0.035em] text-white sm:text-4xl">
                  R$ 128.400
                </p>
              </div>
              <span className="text-xs font-medium text-emerald-300/80">+12,8%</span>
            </div>

            <div className="py-2">
              {COSTS.map((cost) => (
                <div key={cost.label} className="flex items-center gap-3 border-b border-white/[0.06] py-4 last:border-0">
                  <ArrowDown className="size-4 shrink-0 text-rose-300/70" aria-hidden />
                  <span className="flex-1 text-sm text-white/50">{cost.label}</span>
                  <span className="text-sm font-medium tabular-nums text-white/72">− {cost.value}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-4 rounded-xl border border-violet-300/18 bg-violet-300/[0.055] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <CircleCheck className="size-5 text-violet-200" aria-hidden />
                <div>
                  <p className="text-xs text-white/42">Margem após Ads</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums tracking-[-0.025em] text-white">
                    R$ 45.160
                  </p>
                </div>
              </div>
              <p className="text-3xl font-semibold tabular-nums tracking-[-0.04em] text-violet-200">35,2%</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

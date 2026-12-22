"use client";

import { motion, useReducedMotion } from "framer-motion";
import { ArrowDownRight, Minus, TrendingUp } from "lucide-react";

const deductions = [
  { label: "Taxas e comissões", value: "− R$ 24.680" },
  { label: "Fretes e custos", value: "− R$ 31.940" },
  { label: "Investimento em Ads", value: "− R$ 26.620" },
];

export function AuthShowcasePanel() {
  const reduceMotion = useReducedMotion();

  return (
    <aside
      aria-label="Exemplo visual da análise de margem da OrbMetrics"
      className="relative hidden min-h-[calc(100svh-4rem)] flex-1 overflow-hidden border-l border-white/[0.08] bg-[#08080b] lg:flex lg:items-center lg:justify-center lg:px-10 xl:px-16"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-90"
        style={{
          background:
            "radial-gradient(circle at 68% 30%, rgba(129, 76, 255, 0.22), transparent 34%), radial-gradient(circle at 24% 78%, rgba(47, 218, 255, 0.1), transparent 30%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.18]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.06) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
          maskImage: "linear-gradient(to bottom, transparent, black 18%, black 78%, transparent)",
        }}
      />

      <motion.div
        className="relative z-10 w-full max-w-[610px]"
        initial={reduceMotion ? false : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="mb-9 max-w-[520px]">
          <h2 className="text-balance text-3xl font-semibold leading-[1.08] tracking-[-0.045em] text-white xl:text-[2.65rem]">
            Da venda confirmada ao que realmente ficou.
          </h2>
          <p className="mt-4 max-w-[470px] text-sm leading-6 text-white/55 xl:text-base">
            Receita, custos, publicidade e margem reunidos em uma leitura clara da operação.
          </p>
        </div>

        <div className="overflow-hidden rounded-[28px] border border-white/[0.1] bg-[#101014]/90 p-2 shadow-[0_32px_90px_rgba(0,0,0,.48)] backdrop-blur-xl">
          <div className="rounded-[22px] border border-white/[0.07] bg-[#0b0b0e] p-6 xl:p-7">
            <div className="flex items-start justify-between gap-6 border-b border-white/[0.08] pb-6">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/38">
                  Faturamento
                </p>
                <p className="mt-2 text-3xl font-semibold tracking-[-0.045em] text-white xl:text-4xl">
                  R$ 128.400
                </p>
              </div>
              <div className="flex items-center gap-2 rounded-full border border-emerald-300/15 bg-emerald-300/[0.08] px-3 py-1.5 text-xs font-medium text-emerald-200">
                <TrendingUp className="size-3.5" aria-hidden="true" />
                +12,8%
              </div>
            </div>

            <div className="space-y-4 py-6">
              {deductions.map((item, index) => (
                <motion.div
                  key={item.label}
                  className="flex items-center justify-between gap-5 text-sm"
                  initial={reduceMotion ? false : { opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.28 + index * 0.08, duration: 0.45 }}
                >
                  <span className="flex items-center gap-3 text-white/55">
                    <span className="grid size-7 place-items-center rounded-full border border-white/[0.08] bg-white/[0.03]">
                      <Minus className="size-3 text-white/35" aria-hidden="true" />
                    </span>
                    {item.label}
                  </span>
                  <span className="font-medium tabular-nums text-white/72">{item.value}</span>
                </motion.div>
              ))}
            </div>

            <motion.div
              className="relative overflow-hidden rounded-2xl border border-violet-300/20 bg-violet-400/[0.1] p-5"
              initial={reduceMotion ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.48, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-12 -top-16 size-40 rounded-full bg-violet-400/20 blur-3xl"
              />
              <div className="relative flex items-end justify-between gap-6">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-200/70">
                    Margem após Ads
                  </p>
                  <p className="mt-2 text-2xl font-semibold tracking-[-0.035em] text-white xl:text-3xl">
                    R$ 45.160
                  </p>
                </div>
                <div className="flex items-center gap-2 text-right">
                  <ArrowDownRight className="size-4 text-violet-200/60" aria-hidden="true" />
                  <span className="text-lg font-semibold text-violet-100">35,2%</span>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
        <p className="mt-4 text-center text-[11px] tracking-wide text-white/30">
          Dados ilustrativos para demonstração
        </p>
      </motion.div>
    </aside>
  );
}

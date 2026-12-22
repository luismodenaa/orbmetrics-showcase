"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Bell,
  Boxes,
  ChevronDown,
  CircleDollarSign,
  LayoutDashboard,
  Megaphone,
  Package,
  Search,
  ShoppingBag,
  WalletCards,
} from "lucide-react";
import { cn } from "@/lib/utils";

type PeriodKey = "7d" | "14d" | "30d";

type SpotlightData = {
  range: string;
  kpis: Array<{ label: string; value: string; change: string }>;
  revenue: number[];
  margin: number[];
};

const PERIODS: Array<{ key: PeriodKey; label: string }> = [
  { key: "7d", label: "7 dias" },
  { key: "14d", label: "14 dias" },
  { key: "30d", label: "30 dias" },
];

const SPOTLIGHT_DATA: Record<PeriodKey, SpotlightData> = {
  "7d": {
    range: "29 jul a 04 ago",
    kpis: [
      { label: "Faturamento bruto", value: "R$ 34.680", change: "+8,2%" },
      { label: "Pedidos", value: "226", change: "+5,6%" },
      { label: "Margem de contribuição", value: "R$ 13.940", change: "40,2%" },
      { label: "Margem após Ads", value: "R$ 11.820", change: "34,1%" },
    ],
    revenue: [18, 23, 20, 30, 27, 38, 44, 41, 50, 56],
    margin: [8, 10, 9, 13, 12, 16, 19, 18, 22, 24],
  },
  "14d": {
    range: "22 jul a 04 ago",
    kpis: [
      { label: "Faturamento bruto", value: "R$ 67.920", change: "+10,4%" },
      { label: "Pedidos", value: "448", change: "+7,1%" },
      { label: "Margem de contribuição", value: "R$ 27.430", change: "40,4%" },
      { label: "Margem após Ads", value: "R$ 23.780", change: "35,0%" },
    ],
    revenue: [20, 27, 24, 31, 29, 37, 35, 44, 42, 51, 47, 56],
    margin: [9, 12, 11, 14, 13, 17, 16, 20, 19, 23, 21, 25],
  },
  "30d": {
    range: "06 jul a 04 ago",
    kpis: [
      { label: "Faturamento bruto", value: "R$ 128.400", change: "+12,8%" },
      { label: "Pedidos", value: "842", change: "+8,4%" },
      { label: "Margem de contribuição", value: "R$ 51.880", change: "40,4%" },
      { label: "Margem após Ads", value: "R$ 45.160", change: "35,2%" },
    ],
    revenue: [18, 25, 23, 30, 28, 36, 33, 42, 39, 48, 45, 54, 50, 61],
    margin: [8, 11, 10, 13, 12, 16, 15, 19, 18, 22, 21, 25, 23, 28],
  },
};

const NAV_ITEMS = [
  { label: "Visão geral", icon: LayoutDashboard, active: true },
  { label: "Vendas", icon: ShoppingBag },
  { label: "Produtos", icon: Package },
  { label: "Publicidade", icon: Megaphone },
  { label: "Financeiro", icon: WalletCards },
];

const RECENT_SALES = [
  { product: "Kit organizador modular", channel: "Mercado Livre", value: "R$ 289,90", margin: "38,4%" },
  { product: "Luminária de mesa LED", channel: "Shopee", value: "R$ 174,50", margin: "31,7%" },
  { product: "Suporte articulado", channel: "Mercado Livre", value: "R$ 219,00", margin: "35,9%" },
];

function chartPath(values: number[], width = 640, height = 220) {
  const max = 64;
  const xStep = width / (values.length - 1);
  return values
    .map((value, index) => {
      const x = index * xStep;
      const y = height - (value / max) * (height - 20) - 10;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function DashboardSpotlight() {
  const [period, setPeriod] = useState<PeriodKey>("30d");
  const shouldReduceMotion = useReducedMotion() ?? false;
  const data = SPOTLIGHT_DATA[period];
  const revenuePath = useMemo(() => chartPath(data.revenue), [data.revenue]);
  const marginPath = useMemo(() => chartPath(data.margin), [data.margin]);

  return (
    <div className="relative mx-auto max-w-[1220px]">
      <div className="pointer-events-none absolute -left-28 top-8 h-72 w-72 rounded-full bg-violet-600/20 blur-[110px]" aria-hidden />
      <div className="pointer-events-none absolute -right-24 top-24 h-64 w-64 rounded-full bg-fuchsia-400/10 blur-[120px]" aria-hidden />

      <motion.figure
        initial={shouldReduceMotion ? false : { opacity: 0, y: 28, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="relative overflow-hidden rounded-[20px] border border-white/[0.11] bg-[#09090b] shadow-[0_2px_0_rgba(255,255,255,0.05)_inset,0_40px_100px_-32px_rgba(82,48,180,0.42),0_24px_70px_-30px_rgba(0,0,0,0.95)]"
      >
        <figcaption className="sr-only">
          Prévia interativa da futura dashboard OrbMetrics mostrando faturamento,
          pedidos, margem e vendas recentes.
        </figcaption>

        <div className="flex h-9 items-center gap-2 border-b border-white/[0.07] px-4" aria-hidden>
          <span className="size-2.5 rounded-full bg-white/13" />
          <span className="size-2.5 rounded-full bg-white/13" />
          <span className="size-2.5 rounded-full bg-white/13" />
          <span className="mx-auto h-5 w-44 rounded-md bg-white/[0.035]" />
          <span className="w-7" />
        </div>

        <div className="flex min-h-[640px] sm:min-h-[690px] lg:min-h-[720px]">
          <aside className="hidden w-[210px] shrink-0 flex-col border-r border-white/[0.07] bg-[#070708] p-4 lg:flex">
            <Image
              src="/orbmetrics-themedark.png"
              alt="OrbMetrics"
              width={430}
              height={100}
              className="mb-8 h-5 w-auto self-start"
            />
            <nav aria-label="Prévia da navegação da dashboard">
              <ul className="space-y-1">
                {NAV_ITEMS.map(({ label, icon: Icon, active }) => (
                  <li key={label}>
                    <span
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex h-10 items-center gap-3 rounded-lg px-3 text-[13px]",
                        active
                          ? "bg-white/[0.08] font-medium text-white"
                          : "text-white/42",
                      )}
                    >
                      <Icon className={cn("size-4", active && "text-violet-300")} aria-hidden />
                      {label}
                    </span>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="mt-auto border-t border-white/[0.07] pt-4">
              <div className="flex items-center gap-3">
                <span className="flex size-8 items-center justify-center rounded-full bg-violet-400/14 text-xs font-semibold text-violet-200">
                  LM
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-white/78">Loja Modelo</span>
                  <span className="block text-[11px] text-white/38">Conta principal</span>
                </span>
              </div>
            </div>
          </aside>

          <div className="min-w-0 flex-1">
            <div className="flex h-16 items-center justify-between border-b border-white/[0.07] px-4 sm:px-6">
              <div className="flex items-center gap-3">
                <Image
                  src="/icone-orbmetrics.svg"
                  alt=""
                  width={24}
                  height={24}
                  className="size-6 lg:hidden"
                  aria-hidden
                />
                <div className="hidden h-9 w-[260px] items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 text-xs text-white/32 sm:flex" aria-hidden>
                  <Search className="size-3.5" />
                  Buscar pedido, produto ou conta
                </div>
              </div>
              <div className="flex items-center gap-3 text-white/45">
                <span className="hidden text-xs sm:inline">Todas as contas</span>
                <ChevronDown className="hidden size-3.5 sm:block" aria-hidden />
                <span className="h-5 w-px bg-white/[0.08]" aria-hidden />
                <span className="relative flex size-9 items-center justify-center rounded-lg border border-white/[0.07]" aria-hidden>
                  <Bell className="size-4" />
                  <span className="absolute right-2 top-2 size-1.5 rounded-full bg-violet-400" />
                </span>
              </div>
            </div>

            <div className="p-4 sm:p-6 lg:p-7">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold tracking-[-0.025em] text-white sm:text-2xl">
                    Visão geral da operação
                  </h2>
                  <p className="mt-1.5 text-xs text-white/40">Dados consolidados de {data.range}</p>
                </div>
                <div className="inline-flex w-fit rounded-lg border border-white/[0.08] bg-white/[0.025] p-1" role="group" aria-label="Período da prévia">
                  {PERIODS.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={period === item.key}
                      onClick={() => setPeriod(item.key)}
                      className={cn(
                        "min-h-9 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400",
                        period === item.key
                          ? "bg-white/[0.1] text-white"
                          : "text-white/38 hover:text-white/70",
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.08] sm:grid-cols-4">
                {data.kpis.map((kpi, index) => (
                  <div
                    key={kpi.label}
                    className={cn(
                      "min-w-0 bg-[#0c0c0f] p-4 sm:p-5",
                      index > 1 && "hidden sm:block",
                    )}
                  >
                    <p className="truncate text-[11px] text-white/38 sm:text-xs">{kpi.label}</p>
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.p
                        key={`${period}-${kpi.value}`}
                        initial={shouldReduceMotion ? false : { opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={shouldReduceMotion ? undefined : { opacity: 0, y: -5 }}
                        transition={{ duration: 0.18 }}
                        className="mt-2 truncate text-lg font-semibold tabular-nums tracking-[-0.025em] text-white sm:text-xl"
                      >
                        {kpi.value}
                      </motion.p>
                    </AnimatePresence>
                    <p className="mt-1 text-[11px] font-medium text-emerald-300/75">{kpi.change}</p>
                  </div>
                ))}
              </div>

              <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(260px,0.9fr)]">
                <div className="min-w-0 rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-medium text-white/84">Faturamento e margem após Ads</h3>
                      <p className="mt-1 text-[11px] text-white/36">Evolução diária no período selecionado</p>
                    </div>
                    <div className="hidden items-center gap-4 text-[10px] text-white/40 sm:flex" aria-hidden>
                      <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-violet-400" />Faturamento</span>
                      <span className="flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-emerald-300" />Margem</span>
                    </div>
                  </div>

                  <div className="mt-5 aspect-[16/7] min-h-[170px] w-full">
                    <svg viewBox="0 0 640 220" role="img" aria-label={`Gráfico de faturamento e margem de ${data.range}`} className="h-full w-full overflow-visible">
                      {[44, 88, 132, 176].map((y) => (
                        <line key={y} x1="0" y1={y} x2="640" y2={y} stroke="rgba(255,255,255,0.055)" strokeWidth="1" />
                      ))}
                      <motion.path
                        key={`revenue-${period}`}
                        d={revenuePath}
                        fill="none"
                        stroke="#9c7cff"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={shouldReduceMotion ? false : { pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: shouldReduceMotion ? 0 : 0.38 }}
                      />
                      <motion.path
                        key={`margin-${period}`}
                        d={marginPath}
                        fill="none"
                        stroke="#82e5b3"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        initial={shouldReduceMotion ? false : { pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 0.9 }}
                        transition={{ duration: shouldReduceMotion ? 0 : 0.38, delay: shouldReduceMotion ? 0 : 0.06 }}
                      />
                    </svg>
                  </div>

                  <div className="mt-4 flex items-start gap-3 border-t border-white/[0.07] pt-4">
                    <CircleDollarSign className="mt-0.5 size-4 shrink-0 text-violet-300" aria-hidden />
                    <p className="text-xs leading-5 text-white/48">
                      A margem cresceu junto com o faturamento, sem aumento proporcional do custo de Ads.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#0c0c0f] p-4 sm:p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-medium text-white/84">Vendas recentes</h3>
                    <Boxes className="size-4 text-white/30" aria-hidden />
                  </div>
                  <div className="mt-4 divide-y divide-white/[0.07]">
                    {RECENT_SALES.map((sale, index) => (
                      <div key={sale.product} className={cn("py-4", index === 2 && "hidden sm:block")}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-white/74">{sale.product}</p>
                            <p className="mt-1 text-[10px] text-white/34">{sale.channel}</p>
                          </div>
                          <div className="shrink-0 text-right">
                            <p className="text-xs font-medium tabular-nums text-white/78">{sale.value}</p>
                            <p className="mt-1 text-[10px] text-emerald-300/72">{sale.margin} margem</p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <motion.div
          initial={shouldReduceMotion ? false : { opacity: 0, y: -8, x: 8 }}
          whileInView={shouldReduceMotion ? undefined : { opacity: 1, y: 0, x: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.25, delay: 0.9 }}
          className="absolute right-5 top-14 hidden w-64 rounded-xl border border-white/[0.12] bg-[#141418] p-3 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.9)] lg:block"
          aria-hidden
        >
          <div className="flex items-start gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-violet-400/12 text-violet-200">
              <ShoppingBag className="size-4" />
            </span>
            <span>
              <span className="block text-xs font-medium text-white/84">Nova venda confirmada</span>
              <span className="mt-1 block text-[11px] text-white/40">Margem estimada de 36,8%</span>
            </span>
          </div>
        </motion.div>
      </motion.figure>
    </div>
  );
}

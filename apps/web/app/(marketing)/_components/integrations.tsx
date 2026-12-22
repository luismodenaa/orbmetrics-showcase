"use client";

import Image from "next/image";

const integrations = [
  {
    name: "Mercado Livre",
    logo: "/marketplaces/mercadolivre-logo.png",
    status: "Integração ativa",
    description:
      "OAuth oficial, pedidos, produtos, SKUs, custos, Product Ads, promoções e dashboards operacionais.",
    statusClass: "text-emerald-700 dark:text-emerald-400",
    dotClass: "bg-emerald-500",
    opacity: "opacity-100",
    cardClass:
      "ring-2 ring-emerald-300/70 dark:ring-emerald-500/50 shadow-[0_0_0_1px_rgba(16,185,129,0.18)]",
    logoClass: "bg-transparent",
  },
  {
    name: "Shopee",
    logo: "/marketplaces/shoppe-logo.png",
    status: "Integração ativa",
    description: "OAuth oficial · pedidos e produtos sincronizados.",
    statusClass: "text-emerald-700 dark:text-emerald-400",
    dotClass: "bg-emerald-500",
    opacity: "opacity-100",
    cardClass:
      "ring-2 ring-emerald-300/70 dark:ring-emerald-500/50 shadow-[0_0_0_1px_rgba(16,185,129,0.18)]",
    logoClass: "bg-white",
  },
  {
    name: "Amazon",
    logo: "/marketplaces/amazon-logo.png",
    status: "Em breve",
    description: "Roadmap de expansão.",
    statusClass: "text-muted-foreground",
    dotClass: "bg-muted-foreground",
    opacity: "opacity-55",
    cardClass: "",
    logoClass: "bg-transparent",
  },
  {
    name: "Shein",
    logo: "/marketplaces/shein-logo.png",
    status: "Em breve",
    description: "Roadmap de expansão.",
    statusClass: "text-muted-foreground",
    dotClass: "bg-muted-foreground",
    opacity: "opacity-55",
    cardClass: "",
    logoClass: "bg-transparent",
  },
  {
    name: "TikTok Shop",
    logo: "/marketplaces/tiktokshop-logo.png",
    status: "Em breve",
    description: "Roadmap de expansão.",
    statusClass: "text-muted-foreground",
    dotClass: "bg-muted-foreground",
    opacity: "opacity-55",
    cardClass: "",
    logoClass: "bg-transparent",
  },
];

export function Integrations() {
  return (
    <section
      id="integracoes"
      className="scroll-mt-24 border-t border-border/60 bg-background py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 text-center sm:px-6">
        <p className="mb-3 text-xs font-semibold tracking-[0.2em] text-muted-foreground uppercase">
          Integrações
        </p>
        <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
          Integrações ativas e próximas expansões
        </h2>
        <p className="mx-auto mt-4 max-w-2xl leading-relaxed text-muted-foreground">
          Mercado Livre e Shopee já estão conectados com dados reais de operação.
          Amazon, Shein e TikTok Shop seguem no roadmap de expansão.
        </p>

        <div
          className="mx-auto mt-12 grid max-w-5xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
          role="list"
        >
          {integrations.map((intg) => (
            <div
              key={intg.name}
              role="listitem"
              className={`flex min-h-[96px] items-center gap-4 rounded-xl border border-border bg-card px-5 py-4 text-left transition-colors ${intg.opacity} ${intg.cardClass}`}
            >
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-border/60 p-1 ${intg.logoClass}`}
              >
                <Image
                  src={intg.logo}
                  alt={`Logo ${intg.name}`}
                  width={40}
                  height={40}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{intg.name}</p>
                <p
                  className={`mt-0.5 flex items-center gap-1.5 text-xs ${intg.statusClass}`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${intg.dotClass}`}
                  />
                  {intg.status}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  {intg.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

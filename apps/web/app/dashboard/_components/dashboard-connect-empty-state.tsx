"use client";

import { useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  BarChart3,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type MarketplaceId = "MERCADO_LIVRE" | "SHOPEE";

const MARKETPLACES: Array<{
  id: MarketplaceId;
  name: string;
  description: string;
  logo: string;
  logoClass: string;
}> = [
  {
    id: "MERCADO_LIVRE",
    name: "Mercado Livre",
    description: "Pedidos, produtos, Product Ads, promoções e dashboards.",
    logo: "/marketplaces/mercadolivre-logo.png",
    logoClass: "bg-transparent",
  },
  {
    id: "SHOPEE",
    name: "Shopee",
    description: "Pedidos e produtos sincronizados em tempo real.",
    logo: "/marketplaces/shoppe-logo.png",
    logoClass: "bg-white",
  },
];

const STEPS = [
  {
    icon: Link2,
    title: "Conectar conta",
    description: "Autorize o marketplace com OAuth oficial.",
  },
  {
    icon: RefreshCw,
    title: "Sincronizar dados",
    description: "Importamos pedidos e produtos automaticamente.",
  },
  {
    icon: BarChart3,
    title: "Ver margem real",
    description: "Acompanhe vendas, custos e lucro no mesmo lugar.",
  },
] as const;

export function DashboardConnectEmptyState() {
  const [loadingId, setLoadingId] = useState<MarketplaceId | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleConnect(marketplaceId: MarketplaceId) {
    setLoadingId(marketplaceId);
    setError(null);
    try {
      const res = await fetch(`/api/auth/${marketplaceId}/url`);
      const json = (await res.json()) as {
        authUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !json.authUrl) {
        setError(json.message ?? json.error ?? "Erro ao obter URL de autorização");
        return;
      }
      window.location.href = json.authUrl;
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 lg:gap-12">
      <div className="max-w-3xl">
        <p className="mb-3 text-xs font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          Bem-vindo à OrbMetrics
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl lg:text-4xl">
          Conecte seu marketplace para começar
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base lg:text-[1.05rem] lg:leading-7">
          Em poucos minutos você vê vendas, margem e anúncios no mesmo lugar. Pode
          conectar outras contas depois.
        </p>
      </div>

      <ol className="grid gap-4 md:grid-cols-3 md:gap-5">
        {STEPS.map(({ icon: Icon, title, description }, index) => (
          <li
            key={title}
            className="flex gap-4 rounded-xl border border-border/80 bg-card px-5 py-5 md:flex-col md:gap-4"
          >
            <div className="flex items-center gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                {index + 1}
              </span>
              <Icon className="hidden size-4 text-primary md:block" />
            </div>
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-foreground md:text-base">{title}</p>
              <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
            </div>
          </li>
        ))}
      </ol>

      {error ? (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="grid gap-5 sm:grid-cols-2 lg:gap-6">
        {MARKETPLACES.map(({ id, name, description, logo, logoClass }) => (
          <Card
            key={id}
            className="transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-ring"
          >
            <CardContent className="flex h-full flex-col gap-6 p-6 sm:p-7 lg:p-8">
              <div className="flex items-start gap-5">
                <div
                  className={cn(
                    "flex size-16 shrink-0 items-center justify-center rounded-xl border border-border/60 p-2.5",
                    logoClass,
                  )}
                >
                  <Image
                    src={logo}
                    alt={`Logo ${name}`}
                    width={48}
                    height={48}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0 space-y-2 pt-1">
                  <h2 className="text-lg font-semibold text-foreground">{name}</h2>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {description}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="lg"
                className="mt-auto w-full"
                disabled={loadingId !== null}
                onClick={() => void handleConnect(id)}
              >
                {loadingId === id ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <ExternalLink className="mr-2 size-4" />
                )}
                Conectar {name}
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      <p className="flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        Conexão via OAuth oficial. Tokens de acesso ficam protegidos e não são
        expostos no navegador.
      </p>
    </div>
  );
}

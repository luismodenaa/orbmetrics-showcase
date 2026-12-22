import type { LucideIcon } from "lucide-react";
import { BarChart3, Layers, Megaphone } from "lucide-react";

export type AdsPageVariant = "overview" | "campaigns" | "items";

export interface AdsPageMeta {
  title: string;
  description: string;
  icon: LucideIcon;
}

export const ADS_PAGE_META: Record<AdsPageVariant, AdsPageMeta> = {
  overview: {
    title: "Publicidade",
    description:
      "Resultado, eficiência e origem da receita do investimento em Product Ads.",
    icon: BarChart3,
  },
  campaigns: {
    title: "Campanhas",
    description:
      "Priorize campanhas para escalar, corrigir ou acompanhar.",
    icon: Layers,
  },
  items: {
    title: "Anúncios",
    description:
      "Analise retorno, rentabilidade e qualidade de custo por anúncio.",
    icon: Megaphone,
  },
};

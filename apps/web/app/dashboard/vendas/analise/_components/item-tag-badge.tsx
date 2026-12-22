import { cn } from "@/lib/utils";
import type { ItemTag } from "@/lib/types/products";

export const ITEM_TAG_CONFIG: Record<
  ItemTag,
  { label: string; className: string; description: string }
> = {
  campiao: {
    label: "Campeão de Vendas",
    className: "bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20",
    description:
      "Produto que cresceu muito em faturamento em relação ao período anterior e ainda mantém boa margem.",
  },
  estrela_emergente: {
    label: "Ganhando Força",
    className: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20",
    description:
      "Produto que está crescendo em faturamento em relação ao período anterior, mesmo que ainda não seja um campeão.",
  },
  em_queda_rentavel: {
    label: "Perdendo o Ritmo",
    className: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    description:
      "Produto que vendeu menos ou faturou menos que no período anterior, mas ainda mantém uma margem saudável.",
  },
  em_queda_risco: {
    label: "Requer Atenção",
    className: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
    description:
      "Produto que está perdendo desempenho ou está com margem muito baixa. É um sinal para revisar preço, custo, taxas, frete, Ads ou exposição.",
  },
  estavel: {
    label: "Estável e Saudável",
    className: "bg-muted text-muted-foreground border-border",
    description:
      "Produto com venda no período, sem queda relevante e com resultado dentro de uma faixa saudável. Ele não está disparando, mas também não exige ação urgente.",
  },
  vendendo_prejuizo: {
    label: "Vendendo com Prejuízo",
    className: "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20",
    description:
      "Produto que vendeu no período, mas terminou com margem negativa. Ou seja, depois de considerar taxas, frete, custo, imposto e Ads, ele deu prejuízo.",
  },
};

/** Ordem do guia: do mais positivo ao mais crítico. */
export const ITEM_TAG_GUIDE_ORDER: ItemTag[] = [
  "campiao",
  "estrela_emergente",
  "estavel",
  "em_queda_rentavel",
  "em_queda_risco",
  "vendendo_prejuizo",
];

export const ALL_TAGS = Object.entries(ITEM_TAG_CONFIG).map(([value, { label }]) => ({
  value: value as ItemTag,
  label,
}));

interface ItemTagBadgeProps {
  tag: ItemTag;
  className?: string;
}

export function ItemTagBadge({ tag, className }: ItemTagBadgeProps) {
  const config = ITEM_TAG_CONFIG[tag];
  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap",
        config.className,
        className,
      )}
    >
      {config.label}
    </span>
  );
}

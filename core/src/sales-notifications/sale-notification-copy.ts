import type { NotificationTone, SaleNotificationValue } from "@prisma/client";
import type { SaleProfitability } from "../orders/interfaces/i-order.service";

export type SaleNotificationCopy = {
  title: string;
  body: string;
};

const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export function buildSaleNotificationCopy(
  profitability: SaleProfitability,
  tone: NotificationTone,
  value: SaleNotificationValue,
): SaleNotificationCopy {
  const total = BRL.format(profitability.totalAmount);
  const contribution = BRL.format(profitability.contributionAmount);
  const margin = `${profitability.contributionMarginPercent.toLocaleString(
    "pt-BR",
    { minimumFractionDigits: 1, maximumFractionDigits: 1 },
  )}%`;
  const estimateLabel = profitability.hasAllCostData ? "" : " estimada";
  const casualTitle =
    value === "CONTRIBUTION_MARGIN"
      ? resolveCasualTitle(profitability)
      : "Aí sim! Pingou mais uma venda 😎💸";

  return {
    title: tone === "CASUAL" ? casualTitle : "Venda aprovada!",
    body:
      value === "GROSS_AMOUNT"
        ? `Valor: ${total}`
        : `Margem de contribuição${estimateLabel}: ${contribution} (${margin})`,
  };
}

function resolveCasualTitle(profitability: SaleProfitability): string {
  if (profitability.hasAllCostData) {
    const contributionInCents = Math.round(
      profitability.contributionAmount * 100,
    );
    if (contributionInCents < 0) {
      return "Ih... essa venda saiu no prejuízo 😬";
    }
    if (contributionInCents === 0) {
      return "Eita... vendeu, mas não sobrou margem 👀";
    }
  }

  return "Aí sim! Pingou mais uma venda 😎💸";
}

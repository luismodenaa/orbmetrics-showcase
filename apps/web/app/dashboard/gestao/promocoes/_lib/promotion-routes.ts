export function marketplaceLabelFromCode(value: string): string {
  const labels: Record<string, string> = {
    MERCADO_LIVRE: "Mercado Livre",
    SHOPEE: "Shopee",
    AMAZON: "Amazon",
    MAGALU: "Magalu",
  };
  return labels[value] ?? value;
}

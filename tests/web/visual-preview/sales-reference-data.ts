import type { ItemAnalyticsRow } from "@/lib/types/products";
import type { ABCItem } from "@/lib/types/dashboard";

// Dados fictícios para inspecionar os componentes reais sem sessão ou API.
export const salesReferenceItems: ItemAnalyticsRow[] = [
  { title: "Caixa organizadora", revenue: 5040, soldQty: 42, profit: 1095, margin: 21.7, fees: 705, tax: 400, shipping: 420, cmv: 2100, adSpend: 320, tag: "campiao" as const },
  { title: "Kit de potes", revenue: 2960, soldQty: 37, profit: 888, margin: 30, fees: 400, tax: 200, shipping: 280, cmv: 1000, adSpend: 192, tag: "estavel" as const },
  { title: "Suporte de mesa", revenue: 1500, soldQty: 15, profit: 150, margin: 10, fees: 200, tax: 100, shipping: 150, cmv: 700, adSpend: 200, tag: "estavel" as const },
  { title: "Divisória de gaveta", revenue: 300, soldQty: 10, profit: 60, margin: 20, fees: 40, tax: 20, shipping: 30, cmv: 130, adSpend: 20, tag: "estavel" as const },
  { title: "Gancho adesivo", revenue: 200, soldQty: 10, profit: 40, margin: 20, fees: 30, tax: 10, shipping: 20, cmv: 90, adSpend: 10, tag: "estavel" as const },
].map((item, index) => ({ ...item, externalId: `exemplo-${index}`, marketplace: "MERCADO_LIVRE", marketplaceAccountId: "conta-demo", thumbnail: null, sku: null, revenueDelta: 0, soldQtyDelta: 0, marginDelta: 0, hasCost: true }));

export const abcReferenceItems: ABCItem[] = salesReferenceItems.map((item, index) => ({
  ...item, thumbnail: "", profitMargin: item.margin, abcClass: index < 2 ? "A" : index === 2 ? "B" : "C", cumulativeRevenuePercent: [50.4, 80, 95, 98, 100][index],
}));

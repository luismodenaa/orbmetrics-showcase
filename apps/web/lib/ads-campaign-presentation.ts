import type { AdsCampaignRow } from "@/lib/types/ads";

export function adsCampaignStatusLabel(status: string): string {
  if (status === "active") return "Ativa";
  if (status === "archived") return "Encerrada";
  return "Pausada";
}

export function adsCampaignStructureLabel(
  structureType: AdsCampaignRow["structureType"],
): string | null {
  if (structureType === "INDIVIDUAL") return "Individual";
  if (structureType === "GROUP") return "Em grupo";
  if (structureType === "UNKNOWN") return "Estrutura não identificada";
  return null;
}

export function adsCampaignListMetadata(campaign: AdsCampaignRow): string {
  const status = adsCampaignStatusLabel(campaign.status);
  if (campaign.marketplace !== "SHOPEE") {
    return `${campaign.advertisingItemsQuantity.toLocaleString("pt-BR")} anúncio(s) · ${status}`;
  }
  const structure = adsCampaignStructureLabel(campaign.structureType);
  if (campaign.linkedItemsQuantity === null || campaign.linkedItemsQuantity === 0) {
    return `${structure ?? "Estrutura não identificada"} · ${status}`;
  }
  const products = campaign.linkedItemsQuantity === 1 ? "produto" : "produtos";
  return `${campaign.linkedItemsQuantity.toLocaleString("pt-BR")} ${products} · ${structure ?? "Estrutura não identificada"} · ${status}`;
}

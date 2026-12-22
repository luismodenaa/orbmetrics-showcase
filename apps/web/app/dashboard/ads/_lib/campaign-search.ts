export function normalizeCampaignSearch(value: string): string {
  return value.trim().toLocaleLowerCase("pt-BR");
}

export function matchesCampaignSearch(
  campaign: { campaignName: string; campaignId: string },
  search: string,
): boolean {
  const normalizedSearch = normalizeCampaignSearch(search);
  if (!normalizedSearch) return true;

  const name = campaign.campaignName.toLocaleLowerCase("pt-BR");
  const id = campaign.campaignId.toLocaleLowerCase("pt-BR");
  return name.includes(normalizedSearch) || id.includes(normalizedSearch);
}

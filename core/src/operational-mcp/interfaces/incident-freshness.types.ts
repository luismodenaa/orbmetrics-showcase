export type IncidentPeriod = { from: Date; to: Date };
export type IncidentMarketplace = "MERCADO_LIVRE" | "SHOPEE" | "AMAZON" | "MAGALU";
export type IncidentFilter = IncidentPeriod & {
  queueName?: string;
  marketplace?: IncidentMarketplace;
};
export type FreshnessDomain = "sales" | "items" | "visits" | "ads";
export type FreshnessFilter = { marketplaceAccountId?: string; domain?: FreshnessDomain };

export type DigestAggregate = {
  revenue: number;
  orders: number;
  units: number;
  cancelled: number;
  visits: number;
  adSpend: number;
  grossProfit: number;
  contributionProfit: number;
  contributionMargin: number;
  avgTicket: number;
};

export type SalesDigestReport = {
  id: string;
  slot: "MORNING" | "EVENING";
  reportDayKey: string;
  timezone: string;
  generatedAt: string;
  expiresAt: string;
  payload: {
    slot: "MORNING" | "EVENING";
    reportDayKey: string;
    reportDayLabel: string;
    name: string;
    tone: "SERIOUS" | "CASUAL";
    consolidated: DigestAggregate;
    comparison?: {
      comparisonDayLabel: string;
      revenuePct: string | null;
      ordersPct: string | null;
    };
    accounts: Array<{
      marketplaceAccountId: string;
      label: string;
      marketplace: string;
      agg: DigestAggregate;
    }>;
    hourlyBuckets: Array<{
      hour: number;
      orderCount: number;
      revenue: number;
    }>;
  };
};

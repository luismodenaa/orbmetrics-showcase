import { PieChart } from "lucide-react";
import { PageHeader } from "../../../_components/page-header";
import { SalesAnalysisFilters } from "../_components/sales-analysis-filters";
import { SalesAbcTab } from "../_components/sales-abc-tab";
import {
  fetchDashboardOverviewForAbc,
  getOrbmetricsToken,
  readSalesAnalysisParam,
} from "../_lib/sales-analysis-fetch";
import { salesAnalysisTabLegacyRedirect } from "@/lib/vendas-analytics-routes";
import { redirect } from "next/navigation";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SalesAnalysisCurvaAbcPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const tab = readSalesAnalysisParam(params, "tab");
  const legacy = salesAnalysisTabLegacyRedirect(tab, params);
  if (legacy) redirect(legacy);

  const token = await getOrbmetricsToken();
  const overview = await fetchDashboardOverviewForAbc(token, params);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={PieChart}
        title="Curva ABC"
        description="Distribuição do faturamento por produtos — classes A, B e C conforme o período e filtros de conta."
      />

      <SalesAnalysisFilters showItemFilters={false} />

      <SalesAbcTab items={overview?.abcItems ?? []} />
    </div>
  );
}

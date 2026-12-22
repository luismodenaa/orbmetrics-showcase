import { BarChart3 } from "lucide-react";
import { PageHeader } from "@/app/dashboard/_components/page-header";
import { DiagnosticsContent, type DiagnosticsResult } from "./_components/diagnostics-content";
import { getOrbmetricsToken, readSalesAnalysisParam } from "../_lib/sales-analysis-fetch";

interface PageProps { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function DiagnosticsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["companyId", "marketplaceAccountId", "dateFrom", "dateTo", "diagnostic", "search", "page"] as const) {
    const value = readSalesAnalysisParam(params, key);
    if (value) query.set(key, value);
  }
  if (!query.has("dateFrom") || !query.has("dateTo")) {
    query.delete("dateFrom");
    query.delete("dateTo");
    query.set("period", readSalesAnalysisParam(params, "period") ?? "30d");
  }
  query.set("limit", "25");
  let result: DiagnosticsResult | null = null;
  let error = false;
  try {
    const token = await getOrbmetricsToken();
    const response = await fetch(`${process.env.BACKEND_URL}/items/diagnostics?${query}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!response.ok) error = true;
    else result = await response.json() as DiagnosticsResult;
  } catch {
    error = true;
  }
  return <div className="space-y-6">
    <PageHeader icon={BarChart3} title="Diagnóstico de anúncios" description="Encontre anúncios do Mercado Livre que pedem atenção com base em visitas e vendas." />
    <DiagnosticsContent result={result} error={error} />
  </div>;
}

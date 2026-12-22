import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BarChart2 } from "lucide-react";
import { PageHeader } from "../../_components/page-header";
import { SalesAnalysisFilters } from "./_components/sales-analysis-filters";
import { SalesAnalysisKpis } from "./_components/sales-analysis-kpis";
import { SalesAnalysisTable } from "./_components/sales-analysis-table";
import { SalesInsights } from "./_components/sales-insights";
import {
  fetchItemAnalytics,
  getOrbmetricsToken,
  readSalesAnalysisParam,
} from "./_lib/sales-analysis-fetch";
import { salesAnalysisTabLegacyRedirect } from "@/lib/vendas-analytics-routes";
import { normalizePage } from "@/lib/pagination";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function SalesAnalysisPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const tab = readSalesAnalysisParam(params, "tab");
  const legacy = salesAnalysisTabLegacyRedirect(tab, params);
  if (legacy) redirect(legacy);

  const token = await getOrbmetricsToken();
  const result = await fetchItemAnalytics(token, params);

  const page = normalizePage(readSalesAnalysisParam(params, "page"));

  return (
    <div className="space-y-6">
      <PageHeader
        icon={BarChart2}
        title="Análise de Vendas"
        description="Leitura dos produtos que realmente venderam no período, com margem, evolução e sinais de atenção."
      />

      <SalesAnalysisFilters />

      <SalesAnalysisKpis
        summary={result?.summary}
        totalProducts={result?.total ?? 0}
        loading={false}
      />

      {result && result.items.length > 0 ? <SalesInsights result={result} /> : null}

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <header className="border-b border-border/60 px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-2">
            <h2 className="text-base font-semibold text-foreground">
              Produtos vendidos no período
            </h2>
            <p className="text-sm text-muted-foreground">
              {result && result.total > 0
                ? `${result.total.toLocaleString("pt-BR")} produto(s) com venda no período e filtros atuais.`
                : "Nenhum produto vendeu no período e filtros selecionados."}
            </p>
          </div>
        </header>
        <div>
          <SalesAnalysisTable
            items={result?.items ?? []}
            totalRevenue={result?.summary?.revenue ?? 0}
            total={result?.total ?? 0}
            page={page}
            totalPages={result?.totalPages ?? 1}
            loading={false}
          />
        </div>
      </section>
    </div>
  );
}

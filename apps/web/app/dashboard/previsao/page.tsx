import { cookies } from "next/headers";
import { Suspense } from "react";
import { DashboardHeader } from "../_components/dashboard-header";
import { fetchRevenueForecast } from "../_lib/dashboard-server-data";
import { RevenueForecastContent } from "./_components/revenue-forecast-content";
import { RevenueForecastErrorState } from "./_components/revenue-forecast-error-state";

export default async function PrevisaoPage({
  searchParams,
}: {
  searchParams: Promise<{
    marketplace?: string;
    companyId?: string;
    marketplaceAccountId?: string;
  }>;
}) {
  const [cookieStore, params] = await Promise.all([cookies(), searchParams]);
  const token = cookieStore.get("orbmetrics_token")?.value ?? "";
  let forecast: Awaited<ReturnType<typeof fetchRevenueForecast>> | null = null;
  let errorStatus: number | null = null;

  try {
    forecast = await fetchRevenueForecast(token, {
      marketplace: params.marketplace,
      companyId: params.companyId,
      marketplaceAccountId: params.marketplaceAccountId,
    });
  } catch (error) {
    errorStatus = typeof error === "object" && error !== null && "status" in error &&
      typeof error.status === "number" ? error.status : null;
  }

  return (
    <div>
      <Suspense fallback={null}>
        <DashboardHeader title="Previsão" description="Veja quanto o mês pode faturar se o ritmo recente continuar." filterMode="scope" />
      </Suspense>
      {forecast ? <RevenueForecastContent forecast={forecast} /> :
        <RevenueForecastErrorState status={errorStatus} />}
    </div>
  );
}

import { redirect } from "next/navigation";
import { fetchAdsOverview } from "@/lib/api/ads";
import { isAdsBasic, isAdsEmpty } from "@/lib/types/ads";
import { adsTabLegacyRedirect } from "@/lib/ads-routes";
import { AdsFilterBar } from "./_components/ads-filter-bar";
import { AdsEmptyState } from "./_components/ads-empty-state";
import { AdsOverviewTab } from "./_components/ads-overview-tab";
import { AdsBasicOverviewTab } from "./_components/ads-basic-overview-tab";
import { AdsPageChrome } from "./_components/ads-page-chrome";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  buildAdsQueryParams,
  readErrorStatus,
  readSearchParam,
} from "./_lib/ads-search-params";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdsOverviewPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const tab = readSearchParam(params, "tab");
  const legacyRedirect = adsTabLegacyRedirect(tab, params);
  if (legacyRedirect) redirect(legacyRedirect);

  const { queryParams } = buildAdsQueryParams(params);

  let overviewResult = null;
  let errorStatus: number | null = null;

  try {
    overviewResult = await fetchAdsOverview(queryParams);
  } catch (error) {
    errorStatus = readErrorStatus(error);
  }

  const isOverviewEmpty = !overviewResult || isAdsEmpty(overviewResult);

  return (
    <AdsPageChrome variant="overview">
      {errorStatus ? (
        <div className="space-y-6">
          <AdsFilterBar />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {errorStatus === 400
                  ? "Filtro de publicidade inválido"
                  : "Não foi possível carregar a publicidade"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {errorStatus === 400
                ? "Revise a conta selecionada e tente novamente. O escopo informado não é mais válido para este usuário."
                : "O backend não conseguiu responder esta consulta agora. Tente novamente em instantes."}
            </CardContent>
          </Card>
        </div>
      ) : isOverviewEmpty ? (
        <div className="space-y-6">
          <AdsFilterBar />
          <AdsEmptyState />
        </div>
      ) : (
        <div className="space-y-6">
          <AdsFilterBar />
          {overviewResult && !isAdsEmpty(overviewResult) ? (
            isAdsBasic(overviewResult) ? (
              <AdsBasicOverviewTab data={overviewResult} />
            ) : (
              <AdsOverviewTab data={overviewResult} />
            )
          ) : null}
        </div>
      )}
    </AdsPageChrome>
  );
}

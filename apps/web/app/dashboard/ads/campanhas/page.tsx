import { redirect } from "next/navigation";
import { fetchAdsCampaigns } from "@/lib/api/ads";
import { adsTabLegacyRedirect } from "@/lib/ads-routes";
import { AdsFilterBar } from "../_components/ads-filter-bar";
import { AdsCampaignsTab } from "../_components/ads-campaigns-tab";
import { AdsPageChrome } from "../_components/ads-page-chrome";
import { AdsGoalsDialog } from "../_components/ads-goals-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { getServerBillingFeatureAccess } from "@/lib/server-billing-feature-access";
import { PlanAccessRequired } from "../../_components/plan-access-required";
import {
  buildAdsQueryParams,
  readErrorStatus,
  readSearchParam,
} from "../_lib/ads-search-params";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdsCampaignsPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const tab = readSearchParam(params, "tab");
  const legacyRedirect = adsTabLegacyRedirect(tab, params);
  if (legacyRedirect) redirect(legacyRedirect);

  const featureAccess = await getServerBillingFeatureAccess(
    BILLING_FEATURES.ADS_ADVANCED,
  );
  if (!featureAccess.allowed) {
    return (
      <PlanAccessRequired
        feature={BILLING_FEATURES.ADS_ADVANCED}
        requiredPlan={featureAccess.requiredPlan}
      />
    );
  }

  const { period, marketplace, marketplaceAccountId, queryParams, resolvedRange } =
    buildAdsQueryParams(params);
  const status = readSearchParam(params, "status") ?? "all";
  const bucket = readSearchParam(params, "bucket") ?? "all";
  const sort = readSearchParam(params, "sort") ?? "orb";

  let campaignsResult = null;
  let errorStatus: number | null = null;

  try {
    campaignsResult = await fetchAdsCampaigns(queryParams);
  } catch (error) {
    errorStatus = readErrorStatus(error);
  }

  return (
    <AdsPageChrome
      variant="campaigns"
      actions={
        campaignsResult ? (
          <AdsGoalsDialog
            campaigns={campaignsResult.campaigns}
            marketplace={marketplace}
            marketplaceAccountId={marketplaceAccountId}
          />
        ) : undefined
      }
    >
      {errorStatus ? (
        <div className="space-y-6">
          <AdsFilterBar />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {errorStatus === 400
                  ? "Filtro de publicidade inválido"
                  : "Não foi possível carregar as campanhas"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {errorStatus === 400
                ? "Revise a conta selecionada e tente novamente."
                : "O backend não conseguiu responder esta consulta agora. Tente novamente em instantes."}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          <AdsFilterBar />
          {campaignsResult && (
            <AdsCampaignsTab
              data={campaignsResult}
              period={period}
              dateFrom={resolvedRange?.dateFrom}
              dateTo={resolvedRange?.dateTo}
              status={status}
              bucket={bucket}
              sort={sort}
            />
          )}
        </div>
      )}
    </AdsPageChrome>
  );
}

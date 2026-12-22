import { Module } from "@nestjs/common";
import { AdsGoalsModule } from "../ads-goals/ads-goals.module";
import { ItemsModule } from "../items/items.module";
import { SnapshotsModule } from "../snapshots/snapshots.module";
import { AdsCampaignDetailQuery } from "./queries/ads-campaign-detail.query";
import { AdsCampaignsQuery } from "./queries/ads-campaigns.query";
import { AdsItemsQuery } from "./queries/ads-items.query";
import { AdsOverviewQuery } from "./queries/ads-overview.query";

/** Read-only Ads Query Objects over persisted snapshots; shared by the API and the customer MCP. */
@Module({
  imports: [SnapshotsModule, AdsGoalsModule, ItemsModule],
  providers: [AdsOverviewQuery, AdsCampaignsQuery, AdsCampaignDetailQuery, AdsItemsQuery],
  exports: [AdsOverviewQuery, AdsCampaignsQuery, AdsCampaignDetailQuery, AdsItemsQuery],
})
export class AdsAnalyticsModule {}

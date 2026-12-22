import { Module } from "@nestjs/common";
import { CacheModule } from "../cache/cache.module";
import { PositioningAnalysisStateService } from "./positioning-analysis-state.service";

@Module({
  imports: [CacheModule],
  providers: [PositioningAnalysisStateService],
  exports: [PositioningAnalysisStateService],
})
export class PositioningAnalysisModule {}

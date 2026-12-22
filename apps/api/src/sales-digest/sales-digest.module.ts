import { Module } from "@nestjs/common";
import { SalesDigestModule as SalesDigestCoreModule } from "@orbmetrics/core";
import { SalesDigestController } from "./sales-digest.controller";

@Module({
  imports: [SalesDigestCoreModule],
  controllers: [SalesDigestController],
})
export class SalesDigestModule {}

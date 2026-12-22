import { Module } from "@nestjs/common";
import { AdsGoalRepository } from "./ads-goal.repository";

@Module({
  providers: [AdsGoalRepository],
  exports: [AdsGoalRepository],
})
export class AdsGoalsModule {}

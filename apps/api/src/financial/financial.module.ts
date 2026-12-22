import { Module } from "@nestjs/common";
import { FinancialModule as FinancialCoreModule } from "@orbmetrics/core";
import { FinancialController } from "./financial.controller";

@Module({
  imports: [FinancialCoreModule],
  controllers: [FinancialController],
})
export class ApiFinancialModule {}

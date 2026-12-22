import { Module } from "@nestjs/common";
import { MarketplaceAuditLogRepository } from "./marketplace-audit-log.repository";
import { MarketplaceAuditLogService } from "./marketplace-audit-log.service";

@Module({
  providers: [MarketplaceAuditLogRepository, MarketplaceAuditLogService],
  exports: [MarketplaceAuditLogRepository, MarketplaceAuditLogService],
})
export class AuditLogsModule {}

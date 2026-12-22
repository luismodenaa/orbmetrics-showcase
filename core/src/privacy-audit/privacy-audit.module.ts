import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { PrivacyAuditRepository } from "./privacy-audit.repository";
import { PrivacyAuditService } from "./privacy-audit.service";

@Module({
  imports: [PrismaModule],
  providers: [PrivacyAuditRepository, PrivacyAuditService],
  exports: [PrivacyAuditRepository, PrivacyAuditService],
})
export class PrivacyAuditModule {}

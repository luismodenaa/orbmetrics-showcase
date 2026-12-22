import { Global, Module } from "@nestjs/common";
import { PrismaService } from "./prisma.service";
import { RequestQueryMonitorService } from "./request-query-monitor.service";

@Global()
@Module({
  providers: [PrismaService, RequestQueryMonitorService],
  exports: [PrismaService, RequestQueryMonitorService],
})
export class PrismaModule {}

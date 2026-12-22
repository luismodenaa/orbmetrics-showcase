import { Module } from "@nestjs/common";
import { CustomerMcpModule } from "@orbmetrics/core";
import { AuthModule } from "../auth/auth.module";
import { McpConnectionsController } from "./mcp-connections.controller";
import { UserAccessOnlyGuard } from "./user-access-only.guard";

@Module({
  imports: [CustomerMcpModule, AuthModule],
  controllers: [McpConnectionsController],
  providers: [UserAccessOnlyGuard],
})
export class ApiMcpConnectionsModule {}

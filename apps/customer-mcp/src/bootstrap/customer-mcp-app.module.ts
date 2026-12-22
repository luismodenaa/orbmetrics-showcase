import { Module } from "@nestjs/common";
import { CustomerMcpDatabaseModule } from "@orbmetrics/core/customer-mcp/customer-mcp-database.module";
import { CustomerMcpToolsModule } from "@orbmetrics/core/customer-mcp/customer-mcp-tools.module";

/** Process composition: dedicated database pool plus the lean read path. No queues, cache or integrations. */
@Module({ imports: [CustomerMcpDatabaseModule, CustomerMcpToolsModule] })
export class CustomerMcpAppModule {}

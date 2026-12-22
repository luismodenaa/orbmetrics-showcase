import { Module } from "@nestjs/common";
import { MCP_ACCESS_REPOSITORY } from "./interfaces/i-mcp-access.repository";
import { MCP_AUDIT_REPOSITORY } from "./interfaces/i-mcp-audit.repository";
import { MCP_AUTHORIZATION_SERVICE } from "./interfaces/i-mcp-authorization.service";
import { MCP_CONNECTION_REPOSITORY } from "./interfaces/i-mcp-connection.repository";
import { MCP_CONNECTION_SERVICE } from "./interfaces/i-mcp-connection.service";
import { McpAccessRepository } from "./repositories/mcp-access.repository";
import { McpAuditRepository } from "./repositories/mcp-audit.repository";
import { McpConnectionRepository } from "./repositories/mcp-connection.repository";
import { McpAuditService } from "./services/mcp-audit.service";
import { McpAuthorizationService } from "./services/mcp-authorization.service";
import { McpConnectionService } from "./services/mcp-connection.service";

@Module({
  providers: [
    McpConnectionRepository,
    McpAccessRepository,
    McpAuditRepository,
    McpConnectionService,
    McpAuthorizationService,
    McpAuditService,
    { provide: MCP_CONNECTION_REPOSITORY, useExisting: McpConnectionRepository },
    { provide: MCP_ACCESS_REPOSITORY, useExisting: McpAccessRepository },
    { provide: MCP_AUDIT_REPOSITORY, useExisting: McpAuditRepository },
    { provide: MCP_CONNECTION_SERVICE, useExisting: McpConnectionService },
    { provide: MCP_AUTHORIZATION_SERVICE, useExisting: McpAuthorizationService },
  ],
  exports: [MCP_CONNECTION_SERVICE, MCP_AUTHORIZATION_SERVICE, McpAuditService],
})
export class CustomerMcpModule {}

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  MCP_CONNECTION_SERVICE,
  type IMcpConnectionService,
  type McpManagementPrincipal,
} from "@orbmetrics/core";
import { AllowExpiredSubscription } from "../auth/allow-expired-subscription.decorator";
import { JwtAuthGuard } from "../auth/auth.guard";
import type { RolePermissions } from "../common/permissions.types";
import { CreateMcpConnectionDto } from "./dto/create-mcp-connection.dto";
import { ListMcpConnectionsDto } from "./dto/list-mcp-connections.dto";
import { UserAccessOnlyGuard } from "./user-access-only.guard";

interface McpAuthenticatedRequest {
  user: {
    id: string;
    isMember: boolean;
    ownerId: string | null;
    ownerName: string | null;
    permissions: RolePermissions | null;
  };
}

function principalOf(req: McpAuthenticatedRequest): McpManagementPrincipal {
  return {
    userId: req.user.id,
    ownerId: req.user.ownerId ?? req.user.id,
    isMember: Boolean(req.user.isMember),
    permissions: req.user.permissions,
    ownerName: req.user.ownerName ?? null,
  };
}

/**
 * Personal MCP connections of the logged-in user. Every route is allowed after
 * a plan lapse so that connections can still be listed and revoked; the plan
 * gate is enforced by the service on creation and by the MCP on every call.
 */
@Controller("mcp-connections")
@UseGuards(JwtAuthGuard, UserAccessOnlyGuard)
@AllowExpiredSubscription()
export class McpConnectionsController {
  constructor(
    @Inject(MCP_CONNECTION_SERVICE) private readonly connectionService: IMcpConnectionService,
  ) {}

  @Get("overview")
  overview(@Request() req: McpAuthenticatedRequest) {
    return this.connectionService.overview(principalOf(req));
  }

  @Post()
  create(@Request() req: McpAuthenticatedRequest, @Body() dto: CreateMcpConnectionDto) {
    return this.connectionService.create(principalOf(req), dto);
  }

  @Get()
  list(@Request() req: McpAuthenticatedRequest, @Query() query: ListMcpConnectionsDto) {
    return this.connectionService.list(principalOf(req), query.scope ?? "mine");
  }

  @Delete(":id")
  @HttpCode(204)
  async revoke(@Request() req: McpAuthenticatedRequest, @Param("id") id: string) {
    await this.connectionService.revoke(principalOf(req), id);
  }
}

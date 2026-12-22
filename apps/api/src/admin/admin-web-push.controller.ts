import {
  Body,
  Controller,
  Get,
  Inject,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import {
  ADMIN_WEB_PUSH_SERVICE,
  type AdminWebPushUsersPage,
  type IAdminWebPushService,
  type ManualWebPushResult,
} from "@orbmetrics/core";
import { AdminGuard } from "./admin.guard";
import {
  AdminWebPushSendDto,
  AdminWebPushUsersQueryDto,
} from "./dto/admin-web-push.dto";

type AuthenticatedAdminRequest = {
  user: {
    id: string;
  };
};

@Controller("admin/notifications")
@UseGuards(AuthGuard("jwt"), AdminGuard)
export class AdminWebPushController {
  constructor(
    @Inject(ADMIN_WEB_PUSH_SERVICE)
    private readonly service: IAdminWebPushService,
  ) {}

  @Get("users")
  listUsers(
    @Query() query: AdminWebPushUsersQueryDto,
  ): Promise<AdminWebPushUsersPage> {
    return this.service.listUsers(query);
  }

  @Post("send")
  send(
    @Request() request: AuthenticatedAdminRequest,
    @Body() dto: AdminWebPushSendDto,
  ): Promise<ManualWebPushResult> {
    return this.service.sendManual(request.user.id, dto);
  }
}

import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  Request,
  UseGuards,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { UsersService } from "./users.service";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import { RequestEmailChangeDto } from "./dto/request-email-change.dto";
import { ConfirmEmailChangeDto } from "./dto/confirm-email-change.dto";
import { UpdateNotificationPreferencesDto } from "./dto/update-notification-preferences.dto";
import { UpdateSalesDigestDto } from "./dto/update-sales-digest.dto";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";
import { BillingService } from "@orbmetrics/core";
import { AllowExpiredSubscription } from "../auth/allow-expired-subscription.decorator";

@Controller("users")
@UseGuards(JwtAuthGuard)
@AllowExpiredSubscription()
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly posthogService: PosthogService,
    private readonly billingService: BillingService,
  ) {}

  @Get("me/sales-digest")
  getSalesDigestPreferences(@Request() req: any) {
    return this.usersService.getSalesDigestPreferences(req.user.id);
  }

  @Patch("me/sales-digest")
  updateSalesDigestPreferences(
    @Request() req: any,
    @Body() dto: UpdateSalesDigestDto,
  ) {
    return this.usersService.updateSalesDigestPreferences(req.user.id, dto);
  }

  @Get("me/notification-preferences")
  getNotificationPreferences(@Request() req: any) {
    return this.usersService.getNotificationPreferences(req.user.id);
  }

  @Patch("me/notification-preferences")
  updateNotificationPreferences(
    @Request() req: any,
    @Body() dto: UpdateNotificationPreferencesDto,
  ) {
    return this.usersService.updateNotificationPreferences(req.user.id, dto);
  }

  @Get("me")
  async getMe(@Request() req: any) {
    const user = await this.usersService.findById(req.user.id);
    if (!user) throw new UnauthorizedException();
    // Dados do contexto de membro vêm de req.user (JwtStrategy) — sem query extra
    const subscription = await this.billingService.getOverview(
      req.user.ownerId ?? req.user.id,
    );
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phoneNumber: user.phoneNumber,
      timezone: user.timezone,
      isMember: req.user.isMember ?? false,
      ownerId: req.user.ownerId ?? null,
      permissions: req.user.permissions ?? null,
      ownerName: req.user.ownerName ?? null,
      authPurpose: req.user.authPurpose,
      subscription,
    };
  }

  @Patch("me")
  updateProfile(@Request() req: any, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(
      req.user.id,
      dto.name,
      dto.phoneNumber,
    );
  }

  @Post("me/email")
  async requestEmailChange(
    @Request() req: any,
    @Body() dto: RequestEmailChangeDto,
  ) {
    const result = await this.usersService.requestEmailChange(
      req.user.id,
      dto.newEmail,
    );
    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.userEmailChangeRequested,
    });
    return result;
  }

  @Post("me/email/current/confirm")
  confirmCurrentEmailForChange(
    @Request() req: any,
    @Body() dto: ConfirmEmailChangeDto,
  ) {
    return this.usersService.confirmCurrentEmailForChange(req.user.id, dto.code);
  }

  @Post("me/email/confirm")
  async confirmEmailChange(
    @Request() req: any,
    @Body() dto: ConfirmEmailChangeDto,
  ) {
    const result = await this.usersService.confirmEmailChange(req.user.id, dto.code);
    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.userEmailChanged,
    });
    return result;
  }
}

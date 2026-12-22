import { Inject, Injectable } from "@nestjs/common";
import { TeamService } from "@orbmetrics/core";
import type { RequestContext } from "../auth/auth.types";
import {
  AUTH_SERVICE,
  type IAuthService,
} from "../auth/interfaces/i-auth.service";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";
import { UsersService } from "../users/users.service";
import { AcceptInviteDto } from "./dto/accept-invite.dto";

@Injectable()
export class TeamInviteService {
  constructor(
    private readonly teamService: TeamService,
    private readonly usersService: UsersService,
    @Inject(AUTH_SERVICE) private readonly authService: IAuthService,
    private readonly posthogService: PosthogService,
  ) {}

  async validate(token: string) {
    const invite = await this.teamService.validateInvite(token);
    const owner = await this.usersService.findById(invite.ownerId);
    return {
      ownerName: owner?.name ?? null,
      email: invite.email,
      roleId: invite.roleId,
    };
  }

  async accept(dto: AcceptInviteDto, context: RequestContext) {
    const { user, ownerId, isNewUser } = await this.teamService.acceptInvite(
      dto.token,
      {
        name: dto.name,
        phoneNumber: dto.phoneNumber,
      },
    );
    const auth = await this.authService.authenticateInvitedUser(
      user,
      context,
      dto.sessionBinding,
    );

    this.posthogService.capture({
      distinctId: user.id,
      event: POSTHOG_API_EVENTS.teamInviteAccepted,
      properties: {
        owner_id: ownerId,
        is_new_user: isNewUser,
      },
      groups: { owner: ownerId },
    });
    return auth;
  }
}

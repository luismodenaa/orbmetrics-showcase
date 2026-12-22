import { Module } from "@nestjs/common";
import { TeamModule as CoreTeamModule, RolesModule } from "@orbmetrics/core";
import { UsersModule } from "../users/users.module";
import { TeamController } from "./team.controller";
import { OwnerGuard } from "../common/owner.guard";
import { AuthModule } from "../auth/auth.module";
import { TeamInviteService } from "./team-invite.service";

@Module({
  imports: [
    CoreTeamModule,
    RolesModule,
    UsersModule,
    AuthModule,
  ],
  controllers: [TeamController],
  providers: [OwnerGuard, TeamInviteService],
})
export class ApiTeamModule {}

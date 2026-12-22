import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { TeamService } from "./team.service";
import { MemberRepository } from "./member.repository";
import { MemberInviteRepository } from "./member-invite.repository";

@Module({
  imports: [PrismaModule, NotificationsModule],
  providers: [TeamService, MemberRepository, MemberInviteRepository],
  exports: [TeamService, MemberRepository, MemberInviteRepository],
})
export class TeamModule {}

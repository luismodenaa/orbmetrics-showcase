import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RoleRepository } from "./role.repository";
import { RolesService } from "./roles.service";

@Module({
  imports: [PrismaModule],
  providers: [RolesService, RoleRepository],
  exports: [RolesService, RoleRepository],
})
export class RolesModule {}

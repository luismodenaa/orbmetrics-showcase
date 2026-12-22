import { Module } from "@nestjs/common";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";
import { UsersRepository } from "./users.repository";
import { AuthSecurityModule, NotificationsModule, UserPreferencesModule } from "@orbmetrics/core";

@Module({
  imports: [AuthSecurityModule, NotificationsModule, UserPreferencesModule],
  controllers: [UsersController],
  providers: [UsersService, UsersRepository],
  exports: [UsersService],
})
export class UsersModule {}

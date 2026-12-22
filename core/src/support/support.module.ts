import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "../prisma/prisma.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { StorageModule } from "../storage/storage.module";
import { UsersModule } from "../users/users.module";
import { SupportRepository } from "./support.repository";
import { SupportService } from "./support.service";
import { SUPPORT_REPOSITORY } from "./interfaces/i-support.repository";
import { SUPPORT_SERVICE } from "./interfaces/i-support.service";

@Module({
  imports: [PrismaModule, NotificationsModule, StorageModule, UsersModule, ConfigModule],
  providers: [
    { provide: SUPPORT_REPOSITORY, useClass: SupportRepository },
    { provide: SUPPORT_SERVICE, useClass: SupportService },
  ],
  exports: [SUPPORT_SERVICE],
})
export class SupportModule {}

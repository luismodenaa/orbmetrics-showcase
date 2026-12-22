import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { AuthChallengeRepository } from "./auth-challenge.repository";
import { AuthChallengeService } from "./auth-challenge.service";
import { TrustedDeviceRepository } from "./trusted-device.repository";
import { TrustedDeviceService } from "./trusted-device.service";
import { GeoIpService } from "./geo-ip.service";

@Module({
  imports: [PrismaModule],
  providers: [
    AuthChallengeRepository,
    AuthChallengeService,
    TrustedDeviceRepository,
    TrustedDeviceService,
    GeoIpService,
  ],
  exports: [
    AuthChallengeRepository,
    AuthChallengeService,
    TrustedDeviceRepository,
    TrustedDeviceService,
    GeoIpService,
  ],
})
export class AuthSecurityModule {}

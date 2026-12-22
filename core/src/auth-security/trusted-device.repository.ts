import { Injectable } from "@nestjs/common";
import type { TrustedDevice } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  ITrustedDeviceRepository,
  CreateTrustedDeviceData,
  UpdateTrustedDeviceData,
} from "./interfaces/i-trusted-device.repository";

@Injectable()
export class TrustedDeviceRepository implements ITrustedDeviceRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: CreateTrustedDeviceData): Promise<TrustedDevice> {
    return this.prisma.trustedDevice.create({ data });
  }

  findByTokenHash(tokenHash: string): Promise<TrustedDevice | null> {
    return this.prisma.trustedDevice.findUnique({ where: { tokenHash } });
  }

  findByUserId(userId: string): Promise<TrustedDevice[]> {
    return this.prisma.trustedDevice.findMany({ where: { userId } });
  }

  update(id: string, data: UpdateTrustedDeviceData): Promise<TrustedDevice> {
    return this.prisma.trustedDevice.update({ where: { id }, data });
  }

  async revokeAllByUserId(userId: string): Promise<void> {
    await this.prisma.trustedDevice.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

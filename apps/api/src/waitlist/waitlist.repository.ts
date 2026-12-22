import { Injectable } from "@nestjs/common";
import { PrismaService } from "@orbmetrics/core";

@Injectable()
export class WaitlistRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(email: string): Promise<void> {
    await this.prisma.waitlistEntry.upsert({
      where: { email },
      create: { email },
      update: {},
    });
  }
}

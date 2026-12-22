import { Injectable } from "@nestjs/common";
import type { AuthChallengeType } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  IAuthChallengeRepository,
  AuthChallengeSubject,
  CreateAuthChallengeData,
} from "./interfaces/i-auth-challenge.repository";
import type { AuthChallenge } from "@prisma/client";

@Injectable()
export class AuthChallengeRepository implements IAuthChallengeRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: CreateAuthChallengeData): Promise<AuthChallenge> {
    return this.prisma.authChallenge.create({ data });
  }

  findLatestActive(
    subject: AuthChallengeSubject,
    type: AuthChallengeType,
  ): Promise<AuthChallenge | null> {
    return this.prisma.authChallenge.findFirst({
      where: {
        ...subject,
        type,
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  findLastCreated(
    subject: AuthChallengeSubject,
    type: AuthChallengeType,
    since: Date,
  ): Promise<AuthChallenge | null> {
    return this.prisma.authChallenge.findFirst({
      where: {
        ...subject,
        type,
        createdAt: { gt: since },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async reserveAttempt(id: string): Promise<boolean> {
    const result = await this.prisma.authChallenge.updateMany({
      where: {
        id,
        usedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lt: this.prisma.authChallenge.fields.maxAttempts },
      },
      data: { attempts: { increment: 1 } },
    });
    return result.count === 1;
  }

  async consumeIfActive(id: string): Promise<boolean> {
    const result = await this.prisma.authChallenge.updateMany({
      where: {
        id,
        usedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lte: this.prisma.authChallenge.fields.maxAttempts },
      },
      data: { usedAt: new Date() },
    });
    return result.count === 1;
  }

  async invalidatePending(
    subject: AuthChallengeSubject,
    type: AuthChallengeType,
  ): Promise<void> {
    await this.prisma.authChallenge.updateMany({
      where: {
        ...subject,
        type,
        usedAt: null,
      },
      data: { usedAt: new Date() },
    });
  }
}

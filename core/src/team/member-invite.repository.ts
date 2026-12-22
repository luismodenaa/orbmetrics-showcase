import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { Prisma, type MemberInvite, type User } from "@prisma/client";
import { normalizeEmail } from "../shared/utils/email.utils";

export type AcceptMemberInviteResult =
  | {
      status: "accepted";
      user: User;
      ownerId: string;
      isNewUser: boolean;
    }
  | { status: "invalid" }
  | { status: "role_not_owned" }
  | { status: "account_exists" };

export type UpsertMemberInviteResult =
  | { status: "created"; invite: MemberInvite }
  | { status: "role_not_owned" }
  | { status: "account_exists" };

@Injectable()
export class MemberInviteRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(data: {
    ownerId: string;
    email: string;
    roleId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<UpsertMemberInviteResult> {
    const email = normalizeEmail(data.email);
    return this.prisma.$transaction(async (transaction) => {
      const ownedRole = await transaction.role.findFirst({
        where: { id: data.roleId, ownerId: data.ownerId },
        select: { id: true },
      });
      if (!ownedRole) return { status: "role_not_owned" as const };

      const existingUser = await transaction.user.findFirst({
        where: {
          OR: [
            { normalizedEmail: email },
            { email: { equals: email, mode: "insensitive" } },
          ],
        },
        select: { id: true },
      });
      if (existingUser) return { status: "account_exists" as const };

      const invite = await transaction.memberInvite.upsert({
        where: { ownerId_email: { ownerId: data.ownerId, email } },
        update: {
          roleId: data.roleId,
          token: data.tokenHash,
          expiresAt: data.expiresAt,
        },
        create: {
          ownerId: data.ownerId,
          email,
          roleId: data.roleId,
          token: data.tokenHash,
          expiresAt: data.expiresAt,
        },
      });
      return { status: "created" as const, invite };
    });
  }

  async accept(input: {
    tokenHash: string;
    name: string;
    phoneNumber?: string | null;
  }): Promise<AcceptMemberInviteResult> {
    let lastSerializationError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(
          async (transaction) => {
            const now = new Date();
            const invite = await transaction.memberInvite.findUnique({
              where: { token: input.tokenHash },
            });
            if (!invite || invite.expiresAt <= now) {
              return { status: "invalid" as const };
            }

            const ownedRole = await transaction.role.findFirst({
              where: { id: invite.roleId, ownerId: invite.ownerId },
              select: { id: true },
            });
            if (!ownedRole) return { status: "role_not_owned" as const };

            const email = normalizeEmail(invite.email);
            const existingUser = await transaction.user.findFirst({
              where: {
                OR: [
                  { normalizedEmail: email },
                  { email: { equals: email, mode: "insensitive" } },
                ],
              },
              select: { id: true },
            });
            if (existingUser) {
              return { status: "account_exists" as const };
            }

            const claimed = await transaction.memberInvite.deleteMany({
              where: {
                id: invite.id,
                token: input.tokenHash,
                expiresAt: { gt: now },
              },
            });
            if (claimed.count !== 1) return { status: "invalid" as const };

            const user = await transaction.user.create({
              data: {
                email,
                normalizedEmail: email,
                name: input.name,
                password: null,
                phoneNumber: input.phoneNumber ?? null,
                emailVerifiedAt: now,
                preferences: { create: {} },
                companies: {
                  create: {
                    name: "Empresa principal",
                    normalizedName: "empresa principal",
                  },
                },
              },
            });

            await transaction.member.create({
              data: {
                ownerId: invite.ownerId,
                userId: user.id,
                roleId: invite.roleId,
              },
            });

            return {
              status: "accepted" as const,
              user,
              ownerId: invite.ownerId,
              isNewUser: true,
            };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error: unknown) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          return { status: "account_exists" as const };
        }
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2034"
        ) {
          lastSerializationError = error;
          continue;
        }
        throw error;
      }
    }
    throw lastSerializationError;
  }

  findByTokenHash(tokenHash: string): Promise<MemberInvite | null> {
    return this.prisma.memberInvite.findUnique({ where: { token: tokenHash } });
  }

  findById(id: string): Promise<MemberInvite | null> {
    return this.prisma.memberInvite.findUnique({ where: { id } });
  }

  findAllByOwnerId(ownerId: string): Promise<MemberInvite[]> {
    return this.prisma.memberInvite.findMany({
      where: { ownerId },
      orderBy: { createdAt: "desc" },
    });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.memberInvite.delete({ where: { id } });
  }
}

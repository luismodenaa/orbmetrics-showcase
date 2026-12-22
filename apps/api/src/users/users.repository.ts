import { persistMetaRegistration } from "@orbmetrics/core";
import { Injectable } from "@nestjs/common";
import { normalizeEmail, PrismaService } from "@orbmetrics/core";
import {
  IUsersRepository,
  CreateUserData,
  UpdateUserData,
  UserWithAccounts,
  TrialRegistrationData,
} from "./interfaces/i-users.repository";
import type { User } from "@prisma/client";
import { Prisma, SystemRole } from "@prisma/client";

@Injectable()
export class UsersRepository implements IUsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  findByEmail(email: string): Promise<User | null> {
    const normalizedEmail = normalizeEmail(email);
    return this.prisma.user.findFirst({
      where: {
        OR: [
          { normalizedEmail },
          { email: { equals: normalizedEmail, mode: "insensitive" } },
        ],
      },
    });
  }

  create(data: CreateUserData): Promise<User> {
    return this.prisma.user.create({
      data: {
        ...data,
        email: normalizeEmail(data.email),
        normalizedEmail: normalizeEmail(data.email),
        preferences: { create: {} },
        companies: {
          create: { name: "Empresa principal", normalizedName: "empresa principal" },
        },
      },
    });
  }

  createWithTrial(
    data: CreateUserData,
    trial: TrialRegistrationData,
  ): Promise<User> {
    const { metaAttribution, ...subscription } = trial;
    return this.prisma.$transaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          ...data,
          email: normalizeEmail(data.email),
          normalizedEmail: normalizeEmail(data.email),
          preferences: { create: {} },
          subscription: { create: subscription },
          companies: {
            create: { name: "Empresa principal", normalizedName: "empresa principal" },
          },
        },
      });
      await persistMetaRegistration(transaction, user, metaAttribution);
      return user;
    });
  }

  async overwriteUnverifiedWithTrial(
    id: string,
    data: UpdateUserData,
    trial: TrialRegistrationData,
  ): Promise<User> {
    const { metaAttribution, ...subscription } = trial;
    return this.prisma.$transaction(async (transaction) => {
      const user = await transaction.user.update({
        where: { id, emailVerifiedAt: null },
        data: { ...data, emailVerifiedAt: new Date() },
      });
      await transaction.userSubscription.upsert({
        where: { userId: id },
        create: { userId: id, ...subscription },
        update: {
          plan: trial.plan,
          billingInterval: trial.billingInterval,
          trialStartedAt: trial.trialStartedAt,
          trialEndsAt: trial.trialEndsAt,
          affiliateCodeId: trial.affiliateCodeId ?? null,
        },
      });
      await persistMetaRegistration(transaction, user, metaAttribution);
      return user;
    });
  }

  update(id: string, data: UpdateUserData): Promise<User> {
    return this.prisma.user.update({ where: { id }, data });
  }

  async findMany(filters: {
    search?: string;
    role?: SystemRole;
    hasMarketplace?: boolean;
    page: number;
    pageSize: number;
  }): Promise<{ users: UserWithAccounts[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      ...(filters.search && {
        OR: [
          { email: { contains: filters.search, mode: "insensitive" } },
          { name: { contains: filters.search, mode: "insensitive" } },
        ],
      }),
      ...(filters.role && { role: filters.role }),
      ...(filters.hasMarketplace === true && {
        marketplaceAccounts: { some: { isActive: true } },
      }),
      ...(filters.hasMarketplace === false && {
        marketplaceAccounts: { none: {} },
      }),
    };

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
        orderBy: { createdAt: "desc" },
        include: {
          marketplaceAccounts: {
            select: {
              id: true,
              marketplace: true,
              externalId: true,
              sellerName: true,
              syncStatus: true,
              tokenStatus: true,
              isActive: true,
              lastSyncAt: true,
              taxConfiguredAt: true,
              hasProductAds: true,
              createdAt: true,
            },
            orderBy: [{ marketplace: "asc" }, { createdAt: "asc" }],
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return { users, total };
  }

  updateRole(id: string, role: SystemRole): Promise<User> {
    return this.prisma.user.update({ where: { id }, data: { role } });
  }

  markEmailVerified(id: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { emailVerifiedAt: new Date() },
    });
  }

  async revokeAuthSessionsByUserId(id: string): Promise<void> {
    const revokedAt = new Date();
    await this.prisma.$transaction(async (transaction) => {
      await transaction.authSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt },
      });
      await transaction.authRefreshToken.updateMany({
        where: { session: { userId: id }, revokedAt: null },
        data: { revokedAt },
      });
    });
  }
}

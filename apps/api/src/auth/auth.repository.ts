import { persistMetaRegistration } from "@orbmetrics/core";
import { Injectable } from "@nestjs/common";
import { AuthProvider, Prisma, type AuthIdentity, type User } from "@prisma/client";
import { normalizeEmail, PrismaService } from "@orbmetrics/core";
import type { TrialRegistrationData } from "../users/interfaces/i-users.repository";
import type {
  ExternalIdentityInput,
  IAuthRepository,
  PasswordlessUserInput,
  RefreshRotationResult,
  SessionCreationInput,
} from "./interfaces/i-auth.repository";

const REFRESH_CONCURRENCY_GRACE_MS = 10_000;

@Injectable()
export class AuthRepository implements IAuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  findIdentity(
    provider: AuthProvider,
    providerSubject: string,
  ): Promise<(AuthIdentity & { user: User }) | null> {
    return this.prisma.authIdentity.findUnique({
      where: {
        provider_providerSubject: { provider, providerSubject },
      },
      include: { user: true },
    });
  }

  async touchIdentity(id: string): Promise<void> {
    await this.prisma.authIdentity.update({
      where: { id },
      data: { lastUsedAt: new Date() },
    });
  }

  linkIdentity(userId: string, identity: ExternalIdentityInput): Promise<AuthIdentity> {
    return this.prisma.authIdentity.create({
      data: {
        userId,
        provider: identity.provider,
        providerSubject: identity.providerSubject,
        providerEmail: identity.providerEmail,
        emailVerifiedAt: identity.emailVerified ? new Date() : null,
        isPrivateEmail: identity.isPrivateEmail,
      },
    });
  }

  async createUserWithTrialAndIdentity(
    data: PasswordlessUserInput,
    trial: TrialRegistrationData,
    identity: ExternalIdentityInput,
  ): Promise<User> {
    const email = normalizeEmail(data.email);
    const { metaAttribution, ...subscription } = trial;
    return this.prisma.$transaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          name: data.name,
          email,
          normalizedEmail: email,
          password: null,
          phoneNumber: data.phoneNumber ?? null,
          timezone: data.timezone,
          emailVerifiedAt: identity.emailVerified ? new Date() : null,
          preferences: { create: {} },
          subscription: { create: subscription },
          companies: {
            create: { name: "Empresa principal", normalizedName: "empresa principal" },
          },
          authIdentities: {
            create: {
              provider: identity.provider,
              providerSubject: identity.providerSubject,
              providerEmail: identity.providerEmail,
              emailVerifiedAt: identity.emailVerified ? new Date() : null,
              isPrivateEmail: identity.isPrivateEmail,
            },
          },
        },
      });
      await persistMetaRegistration(transaction, user, metaAttribution);
      return user;
    });
  }

  async completeUnverifiedUserWithTrialAndIdentity(
    userId: string,
    data: Omit<PasswordlessUserInput, "email">,
    trial: TrialRegistrationData,
    identity: ExternalIdentityInput,
  ): Promise<User> {
    const { metaAttribution, ...subscription } = trial;
    return this.prisma.$transaction(async (transaction) => {
      const user = await transaction.user.update({
        where: { id: userId, emailVerifiedAt: null },
        data: {
          name: data.name,
          phoneNumber: data.phoneNumber ?? null,
          timezone: data.timezone,
          emailVerifiedAt: new Date(),
        },
      });
      await transaction.userSubscription.upsert({
        where: { userId },
        create: { userId, ...subscription },
        update: {
          plan: trial.plan,
          billingInterval: trial.billingInterval,
          trialStartedAt: trial.trialStartedAt,
          trialEndsAt: trial.trialEndsAt,
          affiliateCodeId: trial.affiliateCodeId ?? null,
        },
      });
      await transaction.authIdentity.create({
        data: {
          userId,
          provider: identity.provider,
          providerSubject: identity.providerSubject,
          providerEmail: identity.providerEmail,
          emailVerifiedAt: identity.emailVerified ? new Date() : null,
          isPrivateEmail: identity.isPrivateEmail,
        },
      });
      await persistMetaRegistration(transaction, user, metaAttribution);
      return user;
    });
  }

  async createSession(input: SessionCreationInput): Promise<string> {
    const session = await this.prisma.authSession.create({
      data: {
        userId: input.userId,
        familyId: input.familyId,
        rememberMe: input.rememberMe,
        idleExpiresAt: input.idleExpiresAt,
        absoluteExpiresAt: input.absoluteExpiresAt,
        userAgentHash: input.userAgentHash,
        lastIpHash: input.ipHash,
        refreshTokens: {
          create: {
            tokenHash: input.refreshTokenHash,
            expiresAt: input.refreshTokenExpiresAt,
          },
        },
        browserBindingHash: input.browserBindingHash,
      },
      select: { id: true },
    });
    return session.id;
  }

  async rotateRefreshToken(input: {
    currentTokenHash: string;
    replacementTokenHash: string;
    replacementExpiresAt: Date;
    nextIdleExpiresAt: Date;
    browserBindingHash: string;
    ipHash?: string;
    userAgentHash?: string;
  }): Promise<RefreshRotationResult> {
    return this.prisma.$transaction(
      async (transaction) => {
        const current = await transaction.authRefreshToken.findUnique({
          where: { tokenHash: input.currentTokenHash },
          include: { session: { include: { user: true } } },
        });

        if (!current) return { status: "invalid" as const };

        const now = new Date();
        const session = current.session;
        const sessionExpired =
          session.revokedAt !== null ||
          session.idleExpiresAt <= now ||
          session.absoluteExpiresAt <= now;
        const tokenExpired = current.revokedAt !== null || current.expiresAt <= now;

        if (current.usedAt) {
          const withinConcurrencyGrace =
            current.usedAt.getTime() >= now.getTime() - REFRESH_CONCURRENCY_GRACE_MS;
          const sameBrowser =
            session.browserBindingHash === input.browserBindingHash;
          if (
            !sessionExpired &&
            !tokenExpired &&
            withinConcurrencyGrace &&
            sameBrowser
          ) {
            const successor = await transaction.authRefreshToken.findUnique({
              where: { tokenHash: input.replacementTokenHash },
              select: {
                sessionId: true,
                usedAt: true,
                revokedAt: true,
                expiresAt: true,
              },
            });
            if (
              successor?.sessionId === session.id &&
              successor.usedAt === null &&
              successor.revokedAt === null &&
              successor.expiresAt > now
            ) {
              return {
                status: "concurrent" as const,
                sessionId: session.id,
                rememberMe: session.rememberMe,
                absoluteExpiresAt: session.absoluteExpiresAt,
                user: session.user,
              };
            }
          }
          await this.revokeSessionInTransaction(transaction, session.id, now);
          return { status: "reused" as const };
        }
        if (sessionExpired || tokenExpired) {
          await this.revokeSessionInTransaction(transaction, session.id, now);
          return { status: "invalid" as const };
        }

        const claimed = await transaction.authRefreshToken.updateMany({
          where: { id: current.id, usedAt: null, revokedAt: null },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) {
          return { status: "retry" as const };
        }

        const replacementExpiresAt = new Date(
          Math.min(
            input.replacementExpiresAt.getTime(),
            session.absoluteExpiresAt.getTime(),
          ),
        );
        const nextIdleExpiresAt = new Date(
          Math.min(
            input.nextIdleExpiresAt.getTime(),
            session.absoluteExpiresAt.getTime(),
          ),
        );
        await transaction.authRefreshToken.create({
          data: {
            sessionId: session.id,
            tokenHash: input.replacementTokenHash,
            expiresAt: replacementExpiresAt,
          },
        });
        await transaction.authSession.update({
          where: { id: session.id },
          data: {
            lastSeenAt: now,
            idleExpiresAt: nextIdleExpiresAt,
            lastIpHash: input.ipHash,
          },
        });

        return {
          status: "rotated" as const,
          sessionId: session.id,
          rememberMe: session.rememberMe,
          absoluteExpiresAt: session.absoluteExpiresAt,
          user: session.user,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async revokeByRefreshTokenHash(tokenHash: string): Promise<void> {
    const token = await this.prisma.authRefreshToken.findUnique({
      where: { tokenHash },
      select: { sessionId: true },
    });
    if (!token) return;

    await this.prisma.$transaction(async (transaction) => {
      await this.revokeSessionInTransaction(
        transaction,
        token.sessionId,
        new Date(),
      );
    });
  }

  async isSessionActive(
    sessionId: string,
    userId: string,
    now: Date,
  ): Promise<boolean> {
    const count = await this.prisma.authSession.count({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        idleExpiresAt: { gt: now },
        absoluteExpiresAt: { gt: now },
      },
    });
    return count === 1;
  }

  private async revokeSessionInTransaction(
    transaction: Prisma.TransactionClient,
    sessionId: string,
    revokedAt: Date,
  ): Promise<void> {
    await transaction.authSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt },
    });
    await transaction.authRefreshToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: { revokedAt },
    });
  }
}

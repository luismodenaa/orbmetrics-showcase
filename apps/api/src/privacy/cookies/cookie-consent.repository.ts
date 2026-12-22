import { Injectable } from "@nestjs/common";
import { PrismaService } from "@orbmetrics/core";
import type { CookieConsentPreference } from "@prisma/client";
import type {
  ICookieConsentRepository,
  UpsertCookieConsentInput,
  UpsertCookieConsentResult,
} from "./interfaces/i-cookie-consent.repository";

@Injectable()
export class CookieConsentRepository implements ICookieConsentRepository {
  constructor(private readonly prisma: PrismaService) {}

  findCurrentBySubjectHash(
    subjectHash: string,
  ): Promise<CookieConsentPreference | null> {
    return this.prisma.cookieConsentPreference.findUnique({
      where: { subjectHash },
    });
  }

  async upsertConsent(
    input: UpsertCookieConsentInput,
  ): Promise<UpsertCookieConsentResult> {
    return this.prisma.$transaction(async (tx) => {
      const preference = await tx.cookieConsentPreference.upsert({
        where: { subjectHash: input.subjectHash },
        create: {
          subjectHash: input.subjectHash,
          userId: input.userId ?? null,
          necessary: input.categories.necessary,
          analytics: input.categories.analytics,
          marketing: input.categories.marketing,
          preferences: input.categories.preferences,
          policyVersion: input.policyVersion,
          bannerVersion: input.bannerVersion,
          lastAction: input.action,
          expiresAt: input.expiresAt,
        },
        update: {
          userId: input.userId ?? undefined,
          necessary: input.categories.necessary,
          analytics: input.categories.analytics,
          marketing: input.categories.marketing,
          preferences: input.categories.preferences,
          policyVersion: input.policyVersion,
          bannerVersion: input.bannerVersion,
          lastAction: input.action,
          expiresAt: input.expiresAt,
        },
      });

      const event = await tx.cookieConsentEvent.create({
        data: {
          preferenceId: preference.id,
          subjectHash: input.subjectHash,
          userId: input.userId ?? null,
          action: input.action,
          necessary: input.categories.necessary,
          analytics: input.categories.analytics,
          marketing: input.categories.marketing,
          preferences: input.categories.preferences,
          policyVersion: input.policyVersion,
          bannerVersion: input.bannerVersion,
          requestIpHash: input.requestIpHash ?? null,
          userAgentHash: input.userAgentHash ?? null,
          pagePath: input.pagePath ?? null,
          retentionUntil: input.retentionUntil,
        },
      });

      return { preference, event };
    });
  }
}

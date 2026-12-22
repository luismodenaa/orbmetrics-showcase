import {
  automaticTrackingPreference,
  allowsMetaMarketing,
  metaCookie,
  registrationMetaEvents,
  metaMarketplaceName,
  metaPlanName,
  buildMetaPayload,
  type MetaConsent,
} from "./meta-conversions.policy";
import { Injectable } from "@nestjs/common";
import { createHmac, randomUUID } from "node:crypto";
import { Prisma, type MetaAttribution, type User } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  META_CONVERSIONS_ENABLED,
  metaConsentVersions,
  type MetaAttributionContext,
  type MetaBrowserEvent,
  type MetaPurchase,
} from "./meta-conversions.types";

/** Transaction participants are called only by repositories that own the domain write. */
export async function persistMetaRegistration(
  tx: Prisma.TransactionClient,
  user: Pick<User, "id" | "email" | "phoneNumber">,
  context?: MetaAttributionContext,
): Promise<void> {
  if (!META_CONVERSIONS_ENABLED() || !context?.metaSubjectId || context.metaMarketingDisabled) return;
  const secret =
    process.env.PRIVACY_AUDIT_SECRET?.trim() || process.env.JWT_SECRET?.trim();
  if (!secret) return;
  const subjectHash = createHmac("sha256", secret)
    .update(context.metaSubjectId)
    .digest("hex");
  const { retentionUntil, ...defaults } = automaticTrackingPreference();
  const created = await tx.cookieConsentPreference.createManyAndReturn({
    data: [{ subjectHash, ...defaults }],
    skipDuplicates: true,
  });
  // A concurrent explicit preference wins the unique insert; never overwrite it.
  const consent = created[0] ?? await tx.cookieConsentPreference.findUnique({
    where: { subjectHash },
  });
  if (!consent) return;
  if (created.length) {
    await tx.cookieConsentEvent.create({ data: {
      preferenceId: consent.id, subjectHash, userId: user.id,
      action: "AUTO_DEFAULT", necessary: defaults.necessary,
      analytics: defaults.analytics, marketing: defaults.marketing,
      preferences: defaults.preferences, policyVersion: defaults.policyVersion,
      bannerVersion: defaults.bannerVersion, pagePath: "/register", retentionUntil,
    } });
  }
  if (!allowsMetaMarketing(consent, user.id)) return;
  const attribution = await tx.metaAttribution.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      consentPreferenceId: consent.id,
      fbp: metaCookie(context.metaFbp),
      fbc: metaCookie(context.metaFbc),
    },
    update: {},
  });
  // An existing attribution may belong to a different consent subject.
  const resolvedAttribution = attribution.consentPreferenceId === consent.id
    ? { ...attribution, consent }
    : await tx.metaAttribution.findUnique({
      where: { userId: user.id }, include: { consent: true },
    });
  if (!resolvedAttribution) return;
  const occurredAt = new Date();
  await persistMetaEvents(tx, user, registrationMetaEvents(user.id).map(event => ({
    ...event, occurredAt, path: "/register",
  })), resolvedAttribution, context.registrationRequest);
}

export async function persistMetaConnection(
  tx: Prisma.TransactionClient,
  userId: string,
  marketplace: string,
): Promise<void> {
  if (!META_CONVERSIONS_ENABLED()) return;
  const name = metaMarketplaceName(marketplace);
  if (!name) return;
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  await persistMetaEvent(
    tx,
    user,
    `conn_${userId}_${name}`,
    "ContaConectada",
    { marketplace: name },
    new Date(),
    "/dashboard/marketplaces",
  );
}

export async function persistMetaPurchase(
  tx: Prisma.TransactionClient,
  userId: string,
  purchase?: MetaPurchase,
): Promise<void> {
  if (!META_CONVERSIONS_ENABLED() || !purchase) return;
  const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
  await persistMetaEvent(
    tx,
    user,
    `purchase_cakto_${purchase.orderId}`,
    "Purchase",
    {
      currency: "BRL",
      content_name: metaPlanName(purchase.plan),
      ...(purchase.amount !== null ? { value: purchase.amount } : {}),
    },
    purchase.paidAt,
    "/dashboard/subscription",
    purchase.amount === null ? purchase.orderId : undefined,
  );
}

async function persistMetaEvent(
  tx: Prisma.TransactionClient,
  user: Pick<User, "id" | "email" | "phoneNumber">,
  eventId: string,
  eventName: string,
  customData: Prisma.InputJsonObject,
  occurredAt: Date,
  path: string,
  recoverOrderId?: string,
) {
  await persistMetaEvents(tx, user, [{
    eventId, eventName, customData, occurredAt, path, recoverOrderId,
  }]);
}

type MetaEventIntent = {
  eventId: string;
  eventName: string;
  customData: Prisma.InputJsonObject;
  occurredAt: Date;
  path: string;
  recoverOrderId?: string;
};

async function persistMetaEvents(
  tx: Prisma.TransactionClient,
  user: Pick<User, "id" | "email" | "phoneNumber">,
  events: MetaEventIntent[],
  knownAttribution?: MetaAttribution & { consent: MetaConsent },
  registrationRequest?: MetaAttributionContext["registrationRequest"],
) {
  const attribution = knownAttribution ?? await tx.metaAttribution.findUnique({
    where: { userId: user.id },
    include: { consent: true },
  });
  if (!attribution || !allowsMetaMarketing(attribution.consent, user.id))
    return;
  const identities = await tx.metaConversionIdentity.createManyAndReturn({
    data: events.map(event => ({ id: event.eventId, userId: user.id })),
    skipDuplicates: true,
    select: { id: true },
  });
  if (!identities.length) return;
  const insertedIds = new Set(identities.map(identity => identity.id));
  await tx.metaConversionEvent.createMany({
    data: events.filter(event => insertedIds.has(event.eventId)).map(event => ({
        id: event.eventId,
        userId: user.id,
        consentPreferenceId: attribution.consentPreferenceId,
        eventName: event.eventName,
        payload: buildMetaPayload({ user, attribution, ...event, registrationRequest }),
        occurredAt: event.occurredAt,
        recoverOrderId: event.recoverOrderId,
      })),
    skipDuplicates: true,
  });
}

export interface IMetaConversionsRepository {
  pendingBrowser(userId: string): Promise<MetaBrowserEvent[]>;
  acknowledgeBrowser(userId: string, ids: string[]): Promise<void>;
  recoverable(): Promise<string[]>;
  claim(
    id: string,
  ): Promise<{
    event: Awaited<ReturnType<MetaConversionsRepository["load"]>>;
    owner: string;
  } | null>;
  finish(
    id: string,
    owner: string,
    status: string,
    errorCode?: string,
  ): Promise<void>;
}

@Injectable()
export class MetaConversionsRepository implements IMetaConversionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async pendingBrowser(userId: string): Promise<MetaBrowserEvent[]> {
    if (!META_CONVERSIONS_ENABLED()) return [];
    const events = await this.prisma.metaConversionEvent.findMany({
      where: {
        userId,
        browserDeliveredAt: null,
        eventName: {
          in: ["CompleteRegistration", "StartTrial", "ContaConectada"],
        },
        occurredAt: { gte: new Date(Date.now() - 10 * 60_000) },
        consent: {
          OR: [{ userId: null }, { userId }],
          marketing: true,
          expiresAt: { gt: new Date() },
          ...metaConsentVersions(),
        },
      },
      take: 10,
      orderBy: { occurredAt: "asc" },
    });
    return events.map((event) => {
      const payload = event.payload as {
        custom_data: Record<string, string | number>;
      };
      return {
        eventId: event.id,
        eventName: event.eventName as MetaBrowserEvent["eventName"],
        customData: payload.custom_data,
      };
    });
  }

  async acknowledgeBrowser(userId: string, ids: string[]): Promise<void> {
    await this.prisma.metaConversionEvent.updateMany({
      where: { userId, id: { in: ids }, browserDeliveredAt: null },
      data: { browserDeliveredAt: new Date() },
    });
  }

  async recoverable(): Promise<string[]> {
    const rows = await this.prisma.metaConversionEvent.findMany({
      where: {
        status: { in: ["pending", "processing"] },
        nextAttemptAt: { lte: new Date() },
        OR: [
          { lockedAt: null },
          { lockedAt: { lt: new Date(Date.now() - 120_000) } },
        ],
      },
      take: 50,
      orderBy: { nextAttemptAt: "asc" },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  load(id: string) {
    return this.prisma.metaConversionEvent.findUniqueOrThrow({
      where: { id },
      include: { consent: true },
    });
  }

  async claim(id: string) {
    const owner = randomUUID();
    const result = await this.prisma.metaConversionEvent.updateMany({
      where: {
        id,
        status: { in: ["pending", "processing"] },
        nextAttemptAt: { lte: new Date() },
        OR: [
          { lockedAt: null },
          { lockedAt: { lt: new Date(Date.now() - 120_000) } },
        ],
      },
      data: {
        status: "processing",
        lockedAt: new Date(),
        lockOwner: owner,
        attempts: { increment: 1 },
      },
    });
    return result.count ? { event: await this.load(id), owner } : null;
  }

  async finish(
    id: string,
    owner: string,
    status: string,
    errorCode?: string,
  ): Promise<void> {
    await this.prisma.metaConversionEvent.updateMany({
      where: { id, lockOwner: owner },
      data: {
        status,
        errorCode: errorCode ?? null,
        lockedAt: null,
        lockOwner: null,
        nextAttemptAt: new Date(Date.now() + 60_000),
      },
    });
  }

  async resolveAmount(
    id: string,
    owner: string,
    payload: Prisma.InputJsonValue,
  ): Promise<void> {
    await this.prisma.metaConversionEvent.updateMany({
      where: { id, lockOwner: owner },
      data: { payload, recoverOrderId: null },
    });
  }

  async purge(): Promise<void> {
    const rows = await this.prisma.metaConversionEvent.findMany({
      where: { createdAt: { lt: new Date(Date.now() - 7 * 86400_000) } },
      take: 500,
      select: { id: true },
    });
    if (rows.length)
      await this.prisma.metaConversionEvent.deleteMany({
        where: { id: { in: rows.map((row) => row.id) } },
      });
    const expired = await this.prisma.metaAttribution.findMany({
      where: {
        consent: {
          OR: [
            { marketing: false },
            { expiresAt: { lte: new Date() } },
            { policyVersion: { not: metaConsentVersions().policyVersion } },
            { bannerVersion: { not: metaConsentVersions().bannerVersion } },
          ],
        },
      },
      take: 500,
      select: { userId: true },
    });
    if (expired.length)
      await this.prisma.metaAttribution.deleteMany({
        where: { userId: { in: expired.map((row) => row.userId) } },
      });
  }
}

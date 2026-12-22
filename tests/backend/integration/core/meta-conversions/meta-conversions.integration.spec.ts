import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, AuthProvider, BillingPlan, BillingInterval } from "@prisma/client";
import { UsersRepository } from "@orbmetrics/api/users/users.repository";
import { AuthRepository } from "@orbmetrics/api/auth/auth.repository";
import { MetaConversionsRepository, persistMetaConnection } from "@orbmetrics/core/meta-conversions/meta-conversions.repository";
import { MetaConversionsService } from "@orbmetrics/core/meta-conversions/meta-conversions.service";

const env = { ...process.env };
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL! }) });
const prefix = `meta-integration-${randomUUID()}`;
const subjectId = randomUUID();
const secret = "meta-integration-secret";
const email = `${prefix}@integration.test`;
const automaticSubjectId = randomUUID();
const automaticSubjectHash = createHmac("sha256", secret).update(automaticSubjectId).digest("hex");
const socialSubjectId = randomUUID();
const socialSubjectHash = createHmac("sha256", secret).update(socialSubjectId).digest("hex");
const concurrentSubjectId = randomUUID();
const concurrentSubjectHash = createHmac("sha256", secret).update(concurrentSubjectId).digest("hex");

before(async () => {
  process.env.META_CONVERSIONS_ENABLED = "true"; process.env.META_PIXEL_ENABLED = "true";
  process.env.META_PIXEL_ID = "1142458787308695"; process.env.PRIVACY_AUDIT_SECRET = secret;
  process.env.COOKIE_CONSENT_POLICY_VERSION = "2026-05-11"; process.env.COOKIE_CONSENT_BANNER_VERSION = "1";
  await prisma.cookieConsentPreference.create({ data: {
    id: prefix, subjectHash: createHmac("sha256", secret).update(subjectId).digest("hex"), marketing: true,
    policyVersion: "2026-05-11", bannerVersion: "1", lastAction: "ACCEPT_ALL", expiresAt: new Date(Date.now() + 60_000),
  } });
});
after(async () => {
  await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
  await prisma.cookieConsentPreference.deleteMany({ where: { OR: [{ id: prefix }, { subjectHash: { in: [automaticSubjectHash, socialSubjectHash, concurrentSubjectHash] } }] } });
  await prisma.$disconnect(); process.env = { ...env };
});

describe("Meta conversions PostgreSQL", () => {
  it("cadastro mantém política, outbox, navegador e entrega atômicos", async () => {
    const repository = new UsersRepository(prisma as never);
    const user = await repository.createWithTrial(
      { email: `${prefix}-automatic@integration.test`, name: "Meta automatic registration" },
      { plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY,
        trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 86400_000),
        metaAttribution: { metaSubjectId: automaticSubjectId } },
    );
    const consent = await prisma.cookieConsentPreference.findUnique({ where: { subjectHash: automaticSubjectHash } });
    assert.ok(consent);
    assert.equal(consent.lastAction, "AUTO_DEFAULT");
    assert.equal(consent.marketing, true);
    assert.equal(await prisma.cookieConsentEvent.count({ where: { preferenceId: consent.id, action: "AUTO_DEFAULT" } }), 1);
    const outbox = new MetaConversionsRepository(prisma as never);
    const browserEvents = await outbox.pendingBrowser(user.id);
    assert.deepEqual(browserEvents.map(event => event.eventId), [`reg_${user.id}`, `trial_${user.id}`]);
    const accepted: string[] = [];
    const service = new MetaConversionsService(outbox, {
      send: async (payload: { event_id: string }) => { accepted.push(payload.event_id); },
    } as never, {} as never);
    for (const event of browserEvents) await service.dispatch(event.eventId);
    assert.deepEqual(accepted, browserEvents.map(event => event.eventId));
    assert.equal(await prisma.metaConversionEvent.count({ where: { userId: user.id, status: "sent" } }), 2);
    await outbox.acknowledgeBrowser(user.id, browserEvents.map(event => event.eventId));
    assert.deepEqual(await outbox.pendingBrowser(user.id), []);
  });

  it("cadastro social cria os mesmos dois eventos sem uma escolha explícita no aviso", async () => {
    const repository = new AuthRepository(prisma as never);
    const socialEmail = `${prefix}-social@integration.test`;
    const user = await repository.createUserWithTrialAndIdentity(
      { name: "Meta social registration", email: socialEmail },
      { plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY,
        trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 86400_000),
        metaAttribution: { metaSubjectId: socialSubjectId } },
      { provider: AuthProvider.GOOGLE, providerSubject: `${prefix}-social`, providerEmail: socialEmail,
        emailVerified: true, isPrivateEmail: false },
    );
    assert.ok(await prisma.cookieConsentPreference.findUnique({ where: { subjectHash: socialSubjectHash } }));
    const events = await prisma.metaConversionEvent.findMany({ where: { userId: user.id }, orderBy: { eventName: "asc" } });
    assert.deepEqual(events.map(event => event.eventName), ["CompleteRegistration", "StartTrial"]);
  });

  it("dois cadastros simultâneos da mesma visita compartilham o consentimento automático", async () => {
    const repository = new UsersRepository(prisma as never);
    const trial = { plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY,
      trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 86400_000),
      metaAttribution: { metaSubjectId: concurrentSubjectId } };
    const users = await Promise.all([1, 2].map(index => repository.createWithTrial(
      { email: `${prefix}-parallel-${index}@integration.test`, name: "Meta parallel registration" }, trial,
    )));
    const consent = await prisma.cookieConsentPreference.findUniqueOrThrow({ where: { subjectHash: concurrentSubjectHash } });
    assert.equal(await prisma.cookieConsentEvent.count({ where: { preferenceId: consent.id, action: "AUTO_DEFAULT" } }), 1);
    assert.equal(await prisma.metaConversionEvent.count({ where: { userId: { in: users.map(user => user.id) } } }), 4);
  });

  it("cadastro é atômico; concorrência, rollback, dedupe e exclusão preservam o contrato", async () => {
    const repository = new UsersRepository(prisma as never);
    const trial = { plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY, trialStartedAt: new Date(), trialEndsAt: new Date(Date.now() + 86400_000), metaAttribution: { metaSubjectId: subjectId } };
    const user = await repository.createWithTrial({ email, name: "Meta integration" }, trial);
    assert.equal(await prisma.metaConversionEvent.count({ where: { userId: user.id } }), 2);
    assert.ok(await prisma.userSubscription.findUnique({ where: { userId: user.id } }));
    await assert.rejects(prisma.$transaction(async tx => {
      await persistMetaConnection(tx, user.id, "MERCADO_LIVRE");
      throw new Error("rollback");
    }), /rollback/);
    assert.equal(await prisma.metaConversionIdentity.count({ where: { id: `conn_${user.id}_mercadolivre` } }), 0);
    await Promise.all([1, 2].map(() => prisma.$transaction(tx => persistMetaConnection(tx, user.id, "SHOPEE"))));
    assert.equal(await prisma.metaConversionEvent.count({ where: { id: `conn_${user.id}_shopee` } }), 1);
    const delivery = new MetaConversionsRepository(prisma as never);
    const claims = await Promise.all([delivery.claim(`conn_${user.id}_shopee`), delivery.claim(`conn_${user.id}_shopee`)]);
    assert.equal(claims.filter(Boolean).length, 1);
    await prisma.metaConversionEvent.deleteMany({ where: { userId: user.id } });
    await prisma.$transaction(tx => persistMetaConnection(tx, user.id, "SHOPEE"));
    assert.equal(await prisma.metaConversionEvent.count({ where: { userId: user.id } }), 0);
    await prisma.user.delete({ where: { id: user.id } });
    assert.equal(await prisma.metaAttribution.count({ where: { userId: user.id } }), 0);
    assert.equal(await prisma.metaConversionIdentity.count({ where: { userId: user.id } }), 0);
  });
});

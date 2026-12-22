import * as assert from "node:assert/strict";
import { it } from "node:test";
import { AuthProvider, BillingInterval, BillingPlan, SystemRole } from "@prisma/client";
import { AuthService } from "@orbmetrics/api/auth/auth.service";
import type { MetaAttributionContext } from "@orbmetrics/core/meta-conversions/meta-conversions.types";

const user = {
  id: "synthetic-user", email: "synthetic@example.com", name: "Synthetic",
  phoneNumber: null, timezone: "America/Sao_Paulo", role: SystemRole.USER,
  createdAt: new Date("2026-10-01T00:00:00Z"),
  emailVerifiedAt: new Date("2026-11-01T00:00:00Z"),
};
const requestContext = {
  ip: "127.0.0.1", userAgent: "BFF",
  metaRegistrationRequest: { clientIpAddress: "8.8.8.8", clientUserAgent: "Synthetic browser/1" },
};
const attribution = {
  metaSubjectId: "subject-1234567890", metaFbp: "fb.1.1793400000000.123", metaFbc: "fb.1.1793400000000.click",
};

type ExistingUser = Omit<typeof user, "emailVerifiedAt"> & { emailVerifiedAt: Date | null };

function fixture(record: object, existing = false, loadedUser: ExistingUser | null = user) {
  const trials: { metaAttribution?: MetaAttributionContext }[] = [];
  const registrations: unknown[] = [];
  const sessions: Record<string, unknown>[] = [];
  const trialSetups: Array<{ userCreatedAt?: Date | null }> = [];
  let consumed = false;
  const persist = async (_data: unknown, trial: { metaAttribution?: MetaAttributionContext }) => {
    trials.push(trial);
    return user;
  };
  const service = new AuthService(
    {
      findById: async () => loadedUser,
      findByEmail: async () => existing ? loadedUser : null,
      createWithTrial: persist,
      overwriteUnverifiedWithTrial: async (_id: string, _name: string, trial: typeof trials[number]) => persist(null, trial),
    } as never,
    {
      createUserWithTrialAndIdentity: persist,
      completeUnverifiedUserWithTrialAndIdentity: async (_id: string, _data: unknown, trial: typeof trials[number]) => {
        if (!loadedUser) throw new Error("usuário anterior indisponível");
        return persist(null, trial);
      },
      createSession: async (session: Record<string, unknown>) => { sessions.push(session); return "session-id"; },
    } as never,
    {} as never, { sign: () => "synthetic-access-token" } as never,
    {} as never, {} as never, {} as never,
    { userRegistered: async (event: unknown) => { registrations.push(event); } } as never,
    { verifySubjectChallenge: async () => undefined, verifyChallenge: async () => undefined } as never,
    {
      get: async () => consumed ? null : Buffer.from(JSON.stringify(record)).toString("base64url"),
      deleteIfMatchesRaw: async () => { if (consumed) return false; consumed = true; return true; },
    } as never,
    { identify: () => undefined, capture: () => undefined } as never,
    {
      prepareTrial: async (input: typeof trialSetups[number]) => {
        trialSetups.push(input);
        return { plan: BillingPlan.PRO, billingInterval: BillingInterval.MONTHLY };
      },
    } as never,
    {} as never, {} as never, {} as never,
  );
  return { service, trials, registrations, sessions, trialSetups };
}

it("concluir um cadastro existente por e-mail ou OAuth usa a data original do titular", async () => {
  const oldUser = { ...user, emailVerifiedAt: null };
  const email = fixture({
    mode: "registration", userId: user.id, rememberMe: false,
    registration: { email: user.email, name: user.name },
  }, true, oldUser);
  const sessionBinding = "b".repeat(32);
  const verified = await email.service.verifyEmail({ attemptToken: "a".repeat(32), code: "123456", sessionBinding }, requestContext);
  assert.equal(verified.registrationCompleted, true);
  assert.deepEqual(email.trialSetups[0].userCreatedAt, user.createdAt);

  const pendingOAuth = {
    existingUnverifiedUserId: user.id, rememberMe: false,
    identity: { provider: AuthProvider.GOOGLE, providerEmail: user.email, emailVerified: true },
  };
  const dto = { registrationToken: "r".repeat(32), sessionBinding, name: user.name };
  const oauth = fixture(pendingOAuth, true, oldUser);
  await oauth.service.completeOAuthRegistration(dto, requestContext);
  assert.deepEqual(oauth.trialSetups[0].userCreatedAt, user.createdAt);

  const missing = fixture(pendingOAuth, false, null);
  await assert.rejects(missing.service.completeOAuthRegistration(dto, requestContext));
  assert.equal(missing.trialSetups[0].userCreatedAt, null);
  assert.equal(missing.trials.length, 0);
});

it("o cadastro por email leva contexto validado ao agregado e login não cria outro cadastro", async () => {
  const registration = fixture({ mode: "registration", rememberMe: false, registration: { email: user.email, name: user.name, subjectHash: "synthetic-subject" } });
  const dto = { ...attribution, attemptToken: "a".repeat(32), code: "123456", sessionBinding: "b".repeat(32) };
  const result = await registration.service.verifyEmail(dto, requestContext);
  assert.equal(result.registrationCompleted, true);
  assert.deepEqual(registration.trials[0].metaAttribution, { ...attribution, metaMarketingDisabled: undefined, registrationRequest: requestContext.metaRegistrationRequest });
  assert.equal(registration.registrations.length, 1);
  assert.equal("metaRegistrationRequest" in registration.sessions[0], false);
  await assert.rejects(registration.service.verifyEmail(dto, requestContext));
  assert.equal(registration.trials.length, 1);

  const login = fixture({ mode: "login", userId: user.id, rememberMe: false }, true);
  assert.equal((await login.service.verifyEmail(dto, requestContext)).registrationCompleted, false);
  assert.equal(login.trials.length, 0);
  assert.equal(login.registrations.length, 0);
});

it("OAuth salva o contexto do cadastro sem aceitar contexto arbitrário do DTO", async () => {
  const oauth = fixture({ rememberMe: false, identity: { provider: AuthProvider.GOOGLE, providerSubject: "synthetic-provider", providerEmail: user.email, emailVerified: true, isPrivateEmail: false } });
  const dto = { ...attribution, registrationToken: "r".repeat(32), sessionBinding: "b".repeat(32), name: "Synthetic" };
  await oauth.service.completeOAuthRegistration(dto, requestContext);
  assert.deepEqual(oauth.trials[0].metaAttribution?.registrationRequest, requestContext.metaRegistrationRequest);
  assert.equal(oauth.registrations.length, 1);
  await assert.rejects(oauth.service.completeOAuthRegistration(dto, requestContext));
  assert.equal(oauth.trials.length, 1);

  const unverified = fixture({ rememberMe: false, identity: { provider: AuthProvider.GOOGLE, providerEmail: user.email } });
  await unverified.service.completeOAuthRegistration({ ...dto, ...{ registrationRequest: requestContext.metaRegistrationRequest } }, { ip: "127.0.0.1", userAgent: "BFF" });
  assert.equal(unverified.trials[0].metaAttribution?.registrationRequest, undefined);
});

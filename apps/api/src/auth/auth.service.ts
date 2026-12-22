import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  AuthProvider,
  BillingInterval,
  BillingPlan,
  Marketplace,
  Prisma,
  SystemRole,
  type User,
} from "@prisma/client";
import * as bcrypt from "bcryptjs";
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "crypto";
import {
  AuthChallengeService,
  BillingService,
  CacheService,
  CompanyService,
  IntegrationsService,
  MarketplaceAccountService,
  MarketplaceAdsConnectionService,
  MarketplaceAdsShopMismatchError,
  type MarketplaceAdsConnectionUserStatus,
  MarketplaceRateLimitError,
  normalizeEmail,
  NotificationService,
  OAuthExchangeContext,
  OperationalEventsService,
  ShopeeAdsApiError,
  ShopeeAdsAuthenticationError,
} from "@orbmetrics/core";
import { UsersService } from "../users/users.service";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";
import { AdminLoginDto } from "./dto/admin-login.dto";
import { AdminVerifyDto } from "./dto/admin-verify.dto";
import { EmailLoginDto } from "./dto/email-login.dto";
import {
  CompleteOAuthDto,
  OAuthIntent,
  StartOAuthDto,
  StartOAuthLinkDto,
  VerifyOAuthLinkDto,
} from "./dto/oauth.dto";
import { RefreshSessionDto } from "./dto/refresh-session.dto";
import { RegisterDto } from "./dto/register.dto";
import { VerifyLoginDto } from "./dto/verify-login.dto";
import type {
  ExternalIdentityInput,
  IAuthRepository,
} from "./interfaces/i-auth.repository";
import { AUTH_REPOSITORY } from "./interfaces/i-auth.repository";
import type { IAuthService } from "./interfaces/i-auth.service";
import {
  OAuthProviderService,
  type ProviderIdentity,
} from "./oauth-provider.service";
import type {
  AdminAuthenticatedResult,
  AuthenticatedResult,
  MarketplaceConnectionOutcome,
  MarketplaceConnectionReason,
  MarketplaceConnectionSurface,
  RequestContext,
  SafeAuthUser,
} from "./auth.types";
import {
  SHOPEE_ADS_ONBOARDING_QUEUE,
  type IShopeeAdsOnboardingQueueService,
} from "./interfaces/i-shopee-ads-onboarding-queue.service";

type EmailChallengeResult = {
  status: "challenge_required";
  flow: "login" | "registration";
  attemptToken: string;
};

type AdminChallengeResult = {
  status: "challenge_required";
  attemptToken: string;
};

type OAuthCallbackResult =
  | { status: "ok"; auth: AuthenticatedResult }
  | {
      status: "registration_required";
      registrationToken: string;
      provider: AuthProvider;
    }
  | {
      status: "link_required";
      linkToken: string;
      provider: AuthProvider;
      maskedEmail: string;
    };

type EmailAttemptRecord = {
  mode: "login" | "registration" | "admin";
  userId?: string;
  rememberMe: boolean;
  registration?: {
    email: string;
    subjectHash?: string;
    name: string;
    phoneNumber?: string;
    timezone?: string;
    plan?: BillingPlan;
    billingInterval?: BillingInterval;
    affiliateCode?: string;
  };
};

type OAuthFlowRecord = {
  provider: AuthProvider;
  bindingHash: string;
  nonce: string;
  pkceVerifier?: string;
  rememberMe: boolean;
  intent: OAuthIntent;
  plan?: BillingPlan;
  billingInterval?: BillingInterval;
  affiliateCode?: string;
  timezone?: string;
};

type PendingOAuthRegistration = {
  identity: ExternalIdentityInput;
  name: string | null;
  rememberMe: boolean;
  existingUnverifiedUserId?: string;
  plan?: BillingPlan;
  billingInterval?: BillingInterval;
  affiliateCode?: string;
  timezone?: string;
};

type PendingOAuthLink = {
  identity: ExternalIdentityInput;
  rememberMe: boolean;
  userId?: string;
  registrationToken?: string;
};

type MarketplaceOAuthStatePayload = {
  purpose: "marketplace_oauth";
  authPurpose: "user_access";
  marketplace: Marketplace;
  jti: string;
  iat?: number;
  exp?: number;
};

type MarketplaceOAuthFlowRecord = {
  userId: string;
  authPurpose: "user_access";
  pkceVerifier: string;
  companyId?: string;
};

type IssuedMarketplaceOAuthFlow = {
  state: string;
  pkceChallenge: string;
};

type MarketplaceAdsOAuthStatePayload = {
  purpose: "marketplace_ads_oauth";
  authPurpose: "user_access";
  marketplace: Marketplace;
  jti: string;
  iat?: number;
  exp?: number;
};

type MarketplaceAdsOAuthFlowRecord = {
  userId: string;
  marketplaceAccountId: string;
  authPurpose: "user_access";
};

type MarketplaceOAuthCallbackInput = {
  state?: string;
  code?: string;
  shopId?: string;
  mainAccountId?: string;
  providerError?: string;
  query?: Record<string, string | string[] | undefined>;
};

type MarketplaceAdsOAuthCallbackInput = {
  state?: string;
  code?: string;
  shopId?: string;
  providerError?: string;
};

type OAuthStateConsumption<T> =
  { flow: T } | { reason: "STATE_EXPIRED" | "UNEXPECTED" };

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ADMIN_TOKEN_TTL_SECONDS = 8 * 60 * 60;
const SESSION_IDLE_TTL_SECONDS = 12 * 60 * 60;
const REMEMBERED_SESSION_IDLE_TTL_SECONDS = 30 * 24 * 60 * 60;
const REMEMBERED_SESSION_ABSOLUTE_TTL_SECONDS = 90 * 24 * 60 * 60;
const EMAIL_ATTEMPT_TTL_SECONDS = 10 * 60;
const OAUTH_FLOW_TTL_SECONDS = 10 * 60;
const OAUTH_PENDING_TTL_SECONDS = 15 * 60;
const EMAIL_ATTEMPT_PREFIX = "auth:email-attempt";
const OAUTH_FLOW_PREFIX = "auth:user-oauth-flow";
const OAUTH_REGISTRATION_PREFIX = "auth:user-oauth-registration";
const OAUTH_LINK_PREFIX = "auth:user-oauth-link";
const ADMIN_LOGIN_ATTEMPT_PREFIX = "auth:admin-login-attempt";
const ADMIN_LOGIN_ATTEMPT_WINDOW_SECONDS = 15 * 60;
const ADMIN_LOGIN_MAX_ATTEMPTS = 10;
const MARKETPLACE_OAUTH_STATE_TTL_SECONDS = 10 * 60;
const MARKETPLACE_OAUTH_STATE_PREFIX = "auth:marketplace-oauth-state";
const MARKETPLACE_ADS_OAUTH_STATE_PREFIX = "auth:marketplace-ads-oauth-state";
const DUMMY_ADMIN_PASSWORD_HASH =
  "$2b$12$Vy6e1/UMyfYGc7DI1f9i3.davK/5N8YRE/Bx2hxHXlkqSV8h.mSmW";
const DEVELOPMENT_EPHEMERAL_METADATA_HMAC_KEY = randomBytes(32);

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#39;",
        '"': "&quot;",
      })[character] ?? character,
  );
}

function buildEmailWrapper(content: string): string {
  return `<!DOCTYPE html>
<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" bgcolor="#f4f4f5" style="padding:32px 16px"><tr><td align="center">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;border-collapse:collapse">
      <tr><td bgcolor="#ffffff" style="padding:28px 32px;text-align:center;border-radius:12px 12px 0 0;border-bottom:1px solid #f0f0f0"><img src="https://orbmetrics.example/orbmetrics-themelight.png" alt="OrbMetrics" width="160" style="display:block;margin:0 auto;border:0;width:160px;max-width:100%;height:auto"></td></tr>
      <tr><td bgcolor="#ffffff" style="padding:32px 28px">${content}</td></tr>
      <tr><td bgcolor="#ffffff" style="padding:0 28px 24px;border-top:1px solid #f0f0f0;border-radius:0 0 12px 12px"><p style="margin:16px 0 0;color:#9ca3af;font-size:12px;text-align:center;line-height:1.5">Este é um e-mail automático — por favor, não responda.<br>OrbMetrics · orbmetrics.example</p></td></tr>
    </table>
  </td></tr></table>
</body></html>`;
}

function buildAccessCodeEmailHtml(
  name: string,
  code: string,
  title: string,
  description: string,
): string {
  return buildEmailWrapper(`
    <h2 style="margin:0 0 8px;font-size:20px;color:#0f0f0f">${escapeHtml(title)}</h2>
    <p style="margin:0 0 16px;color:#374151">Olá, <strong>${escapeHtml(name)}</strong>!</p>
    <p style="margin:0 0 24px;color:#374151">${escapeHtml(description)}</p>
    <div style="font-size:34px;font-weight:700;letter-spacing:10px;text-align:center;padding:20px;background:#f4f4f5;border-radius:10px;margin:0 0 24px;color:#0f0f0f">${escapeHtml(code)}</div>
    <p style="margin:0;color:#6b7280;font-size:13px;line-height:1.6">O código expira em 10 minutos e pode ser utilizado uma única vez. Se não foi você, ignore este e-mail.</p>
  `);
}

@Injectable()
export class AuthService implements IAuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    @Inject(AUTH_REPOSITORY)
    private readonly authRepository: IAuthRepository,
    private readonly oauthProviderService: OAuthProviderService,
    private readonly jwtService: JwtService,
    private readonly integrationsService: IntegrationsService,
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly notificationService: NotificationService,
    private readonly operationalEventsService: OperationalEventsService,
    private readonly authChallengeService: AuthChallengeService,
    private readonly cacheService: CacheService,
    private readonly posthogService: PosthogService,
    private readonly billingService: BillingService,
    private readonly companyService: CompanyService,
    private readonly marketplaceAdsConnectionService: MarketplaceAdsConnectionService,
    @Inject(SHOPEE_ADS_ONBOARDING_QUEUE)
    private readonly shopeeAdsOnboardingQueue: IShopeeAdsOnboardingQueueService,
  ) {}

  getOAuthProviders(): { google: boolean; apple: boolean } {
    return {
      google: this.oauthProviderService.isEnabled(AuthProvider.GOOGLE),
      apple: this.oauthProviderService.isEnabled(AuthProvider.APPLE),
    };
  }

  async register(dto: RegisterDto): Promise<EmailChallengeResult> {
    const email = normalizeEmail(dto.email);
    // Valida plano/afiliado antes de qualquer desvio por existência da conta,
    // evitando que erros controláveis virem um oráculo de enumeração de e-mail.
    await this.billingService.prepareTrial({
      plan: dto.plan ?? BillingPlan.PRO,
      billingInterval: dto.billingInterval ?? BillingInterval.MONTHLY,
      affiliateCode: dto.affiliateCode,
    });
    const existing = await this.usersService.findByEmail(email);

    if (existing?.role === SystemRole.ADMIN) {
      return this.createEmailAttempt(
        { mode: "login", rememberMe: dto.rememberMe ?? false },
        "registration",
      );
    }

    if (existing?.emailVerifiedAt) {
      await this.createAndSendChallengeSafely(
        existing,
        "LOGIN_CHALLENGE",
        "Seu código de acesso",
        "Use o código abaixo para entrar no OrbMetrics.",
        true,
      );
      return this.createEmailAttempt(
        {
          mode: "login",
          userId: existing.id,
          rememberMe: dto.rememberMe ?? false,
        },
        "registration",
      );
    }

    let subjectHash: string | undefined;
    if (existing) {
      await this.createAndSendChallengeSafely(
        existing,
        "EMAIL_VERIFICATION",
        "Confirme seu cadastro",
        "Use o código abaixo para confirmar seu cadastro no OrbMetrics.",
        true,
      );
    } else {
      subjectHash = this.hashProtectedIdentifier("email-registration", email);
      await this.createAndSendSubjectChallengeSafely(
        email,
        dto.name.trim(),
        subjectHash,
        "Confirme seu cadastro",
        "Use o código abaixo para confirmar seu cadastro no OrbMetrics.",
      );
    }
    return this.createEmailAttempt(
      {
        mode: "registration",
        userId: existing?.id,
        rememberMe: dto.rememberMe ?? false,
        registration: {
          email,
          subjectHash,
          name: dto.name.trim(),
          phoneNumber: dto.phoneNumber,
          timezone: dto.timezone,
          plan: dto.plan,
          billingInterval: dto.billingInterval,
          affiliateCode: dto.affiliateCode,
        },
      },
      "registration",
    );
  }

  async startEmailLogin(dto: EmailLoginDto): Promise<EmailChallengeResult> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user || user.role === SystemRole.ADMIN) {
      return this.createEmailAttempt(
        { mode: "login", rememberMe: dto.rememberMe ?? false },
        "login",
      );
    }

    const mode = user.emailVerifiedAt ? "login" : "registration";
    await this.createAndSendChallengeSafely(
      user,
      mode === "login" ? "LOGIN_CHALLENGE" : "EMAIL_VERIFICATION",
      mode === "login" ? "Seu código de acesso" : "Confirme seu cadastro",
      mode === "login"
        ? "Use o código abaixo para entrar no OrbMetrics."
        : "Use o código abaixo para confirmar seu cadastro no OrbMetrics.",
      true,
    );
    return this.createEmailAttempt(
      {
        mode,
        userId: user.id,
        rememberMe: dto.rememberMe ?? false,
        ...(mode === "registration"
          ? {
              registration: {
                email: normalizeEmail(user.email),
                name: user.name,
              },
            }
          : {}),
      },
      "login",
    );
  }

  async verifyEmail(
    dto: VerifyLoginDto,
    context: RequestContext,
  ): Promise<AuthenticatedResult> {
    const entry = await this.readCacheRecord<EmailAttemptRecord>(
      this.emailAttemptKey(dto.attemptToken),
    );
    if (!entry || entry.value.mode === "admin") {
      throw new UnauthorizedException("Código inválido ou expirado");
    }
    const isRegistration = entry.value.mode === "registration";
    const registration = entry.value.registration;
    let user = entry.value.userId
      ? await this.usersService.findById(entry.value.userId)
      : null;
    if (user?.role === SystemRole.ADMIN) {
      throw new UnauthorizedException("Código inválido ou expirado");
    }

    let trial;
    if (isRegistration) {
      if (!registration?.email) {
        throw new UnauthorizedException("Código inválido ou expirado");
      }
      trial = await this.billingService.prepareTrial({
        plan: registration.plan ?? BillingPlan.PRO,
        billingInterval:
          registration.billingInterval ?? BillingInterval.MONTHLY,
        affiliateCode: registration.affiliateCode,
        ...(user ? { userCreatedAt: user.createdAt } : {}),
      });
      if (user) {
        await this.authChallengeService.verifyChallenge(
          user.id,
          "EMAIL_VERIFICATION",
          dto.code,
        );
      } else if (registration.subjectHash) {
        await this.authChallengeService.verifySubjectChallenge(
          registration.subjectHash,
          "EMAIL_VERIFICATION",
          dto.code,
        );
      } else {
        throw new UnauthorizedException("Código inválido ou expirado");
      }
    } else {
      if (!user) {
        throw new UnauthorizedException("Código inválido ou expirado");
      }
      await this.authChallengeService.verifyChallenge(
        user.id,
        "LOGIN_CHALLENGE",
        dto.code,
      );
    }
    if (trial) trial = { ...trial, metaAttribution: { metaMarketingDisabled: dto.metaMarketingDisabled, metaSubjectId: dto.metaSubjectId, metaFbp: dto.metaFbp, metaFbc: dto.metaFbc, registrationRequest: context.metaRegistrationRequest } };
    await this.consumeCacheRecord(
      this.emailAttemptKey(dto.attemptToken),
      entry.raw,
    );

    let authenticatedUser: User | null = user;
    let registrationCompleted = false;
    if (isRegistration && registration && trial) {
      let completedNow = false;
      if (!user) {
        user = await this.usersService.findByEmail(registration.email);
      }
      if (user?.role === SystemRole.ADMIN) {
        throw new UnauthorizedException("Código inválido ou expirado");
      }
      if (!user) {
        try {
          authenticatedUser = await this.usersService.createWithTrial(
            {
              name: registration.name,
              email: registration.email,
              password: null,
              phoneNumber: registration.phoneNumber,
              timezone: registration.timezone,
              emailVerifiedAt: new Date(),
            },
            trial,
          );
          completedNow = true;
        } catch (error: unknown) {
          if (
            !(error instanceof Prisma.PrismaClientKnownRequestError) ||
            error.code !== "P2002"
          ) {
            throw error;
          }
          user = await this.usersService.findByEmail(registration.email);
          if (!user || user.role === SystemRole.ADMIN) {
            throw new ConflictException("Não foi possível concluir o cadastro");
          }
          if (user.emailVerifiedAt) {
            authenticatedUser = user;
          } else {
            authenticatedUser =
              await this.usersService.overwriteUnverifiedWithTrial(
                user.id,
                registration.name,
                trial,
                registration.phoneNumber ?? user.phoneNumber,
                registration.timezone ?? user.timezone,
              );
            completedNow = true;
          }
        }
      } else if (!user.emailVerifiedAt) {
        authenticatedUser =
          await this.usersService.overwriteUnverifiedWithTrial(
            user.id,
            registration.name,
            trial,
            registration.phoneNumber ?? user.phoneNumber,
            registration.timezone ?? user.timezone,
          );
        completedNow = true;
      } else {
        authenticatedUser = user;
      }
      if (!authenticatedUser) {
        throw new ConflictException("Não foi possível concluir o cadastro");
      }
      registrationCompleted = completedNow;
      if (completedNow) {
        await this.recordUserRegistration(authenticatedUser);
      } else {
        this.recordUserLogin(authenticatedUser);
      }
    } else {
      if (!authenticatedUser) {
        throw new UnauthorizedException("Código inválido ou expirado");
      }
      this.recordUserLogin(authenticatedUser);
    }

    if (!authenticatedUser) {
      throw new UnauthorizedException("Código inválido ou expirado");
    }

    const auth = await this.createUserSession(
      authenticatedUser,
      entry.value.rememberMe,
      context,
      dto.sessionBinding,
    );
    return { ...auth, registrationCompleted };
  }

  async startAdminLogin(dto: AdminLoginDto): Promise<AdminChallengeResult> {
    const adminAttemptKey = `${ADMIN_LOGIN_ATTEMPT_PREFIX}:${this.hashProtectedIdentifier(
      "admin-login",
      normalizeEmail(dto.email),
    )}`;
    const user = await this.usersService.findByEmail(dto.email);
    const candidateHash =
      user?.role === SystemRole.ADMIN && user.password
        ? user.password
        : DUMMY_ADMIN_PASSWORD_HASH;
    const passwordMatches = await bcrypt.compare(dto.password, candidateHash);
    if (
      !user ||
      user.role !== SystemRole.ADMIN ||
      !user.password ||
      !passwordMatches
    ) {
      const adminAttempts = await this.cacheService.incr(
        adminAttemptKey,
        ADMIN_LOGIN_ATTEMPT_WINDOW_SECONDS,
      );
      if (adminAttempts > ADMIN_LOGIN_MAX_ATTEMPTS) {
        throw new HttpException(
          "Muitas tentativas. Aguarde antes de tentar novamente.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException("Credenciais inválidas");
    }
    await this.cacheService.del(adminAttemptKey);

    await this.createAndSendChallengeSafely(
      user,
      "LOGIN_CHALLENGE",
      "Código administrativo",
      "Use o código abaixo para concluir o acesso ao painel administrativo.",
    );
    return this.createAdminAttempt(user.id);
  }

  async verifyAdmin(dto: AdminVerifyDto): Promise<AdminAuthenticatedResult> {
    const key = this.emailAttemptKey(dto.attemptToken);
    const entry = await this.readCacheRecord<EmailAttemptRecord>(key);
    if (!entry || entry.value.mode !== "admin" || !entry.value.userId) {
      throw new UnauthorizedException("Código inválido ou expirado");
    }
    const user = await this.usersService.findById(entry.value.userId);
    if (!user || user.role !== SystemRole.ADMIN) {
      throw new UnauthorizedException("Código inválido ou expirado");
    }
    await this.authChallengeService.verifyChallenge(
      user.id,
      "LOGIN_CHALLENGE",
      dto.code,
    );
    await this.consumeCacheRecord(key, entry.raw);
    return {
      status: "ok",
      accessToken: this.issueAdminJwt(user),
      accessTokenMaxAgeSeconds: ADMIN_TOKEN_TTL_SECONDS,
      user: this.safeUser(user),
    };
  }

  async refreshSession(
    dto: RefreshSessionDto,
    context: RequestContext,
  ): Promise<AuthenticatedResult> {
    const replacement = this.deriveRefreshReplacement(
      dto.refreshToken,
      dto.sessionBinding,
    );
    const currentHash = this.hashSecret(dto.refreshToken);
    const replacementHash = this.hashSecret(replacement);
    const now = new Date();
    let rotation;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const provisionalIdle = new Date(
          now.getTime() + REMEMBERED_SESSION_IDLE_TTL_SECONDS * 1_000,
        );
        const candidate = await this.authRepository.rotateRefreshToken({
          currentTokenHash: currentHash,
          replacementTokenHash: replacementHash,
          replacementExpiresAt: provisionalIdle,
          nextIdleExpiresAt: provisionalIdle,
          browserBindingHash: this.hashSecret(dto.sessionBinding),
          ipHash: this.hashOptional(context.ip),
          userAgentHash: this.hashOptional(context.userAgent),
        });
        if (candidate.status === "retry") continue;
        rotation = candidate;
        break;
      } catch (error: unknown) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2034"
        ) {
          if (attempt < 2) continue;
          throw new ServiceUnavailableException(
            "Não foi possível renovar a sessão. Tente novamente.",
          );
        }
        throw error;
      }
    }

    if (!rotation) {
      throw new ServiceUnavailableException(
        "Não foi possível renovar a sessão. Tente novamente.",
      );
    }
    if (rotation.status !== "rotated" && rotation.status !== "concurrent") {
      throw new UnauthorizedException("Sessão inválida ou expirada");
    }

    const maxAge = rotation.rememberMe
      ? Math.max(
          0,
          Math.min(
            REMEMBERED_SESSION_IDLE_TTL_SECONDS,
            Math.floor(
              (rotation.absoluteExpiresAt.getTime() - Date.now()) / 1_000,
            ),
          ),
        )
      : null;
    return {
      status: "ok",
      accessToken: this.issueUserJwt(rotation.user, rotation.sessionId),
      refreshToken: replacement,
      accessTokenMaxAgeSeconds: ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenMaxAgeSeconds: maxAge,
      user: this.safeUser(rotation.user),
    };
  }

  async logout(refreshToken: string): Promise<void> {
    if (!refreshToken || refreshToken.length > 256) return;
    await this.authRepository.revokeByRefreshTokenHash(
      this.hashSecret(refreshToken),
    );
  }

  async authenticateInvitedUser(
    user: User,
    context: RequestContext,
    sessionBinding: string,
  ): Promise<AuthenticatedResult> {
    if (user.role === SystemRole.ADMIN) {
      throw new UnauthorizedException(
        "Conta administrativa não pode aceitar convite",
      );
    }
    this.recordUserLogin(user);
    return this.createUserSession(user, false, context, sessionBinding);
  }

  async startOAuth(
    provider: AuthProvider,
    dto: StartOAuthDto,
  ): Promise<{ authorizationUrl: string }> {
    const state = this.generateOpaqueToken();
    const nonce = this.generateOpaqueToken();
    const pkceVerifier =
      provider === AuthProvider.GOOGLE
        ? this.generatePkceVerifier()
        : undefined;
    const flow: OAuthFlowRecord = {
      provider,
      bindingHash: this.hashSecret(dto.browserBinding),
      nonce,
      pkceVerifier,
      rememberMe: dto.rememberMe ?? false,
      intent: dto.intent ?? OAuthIntent.LOGIN,
      plan: dto.plan,
      billingInterval: dto.billingInterval,
      affiliateCode: dto.affiliateCode,
      timezone: dto.timezone,
    };
    await this.storeCacheRecord(
      this.oauthFlowKey(provider, state),
      flow,
      OAUTH_FLOW_TTL_SECONDS,
    );
    return {
      authorizationUrl: this.oauthProviderService.buildAuthorizationUrl({
        provider,
        state,
        nonce,
        pkceChallenge: pkceVerifier
          ? this.buildPkceChallenge(pkceVerifier)
          : undefined,
      }),
    };
  }

  async completeOAuthCallback(input: {
    provider: AuthProvider;
    state: string;
    code: string;
    browserBinding: string;
    appleUser?: string;
    context: RequestContext;
  }): Promise<OAuthCallbackResult> {
    const key = this.oauthFlowKey(input.provider, input.state);
    const entry = await this.readCacheRecord<OAuthFlowRecord>(key);
    if (
      !entry ||
      entry.value.provider !== input.provider ||
      !this.safeEqual(
        entry.value.bindingHash,
        this.hashSecret(input.browserBinding),
      )
    ) {
      throw new UnauthorizedException("Fluxo OAuth inválido ou expirado");
    }
    await this.consumeCacheRecord(key, entry.raw);

    const providerIdentity =
      await this.oauthProviderService.exchangeAuthorizationCode({
        provider: input.provider,
        code: input.code,
        nonce: entry.value.nonce,
        pkceVerifier: entry.value.pkceVerifier,
        appleUser: input.appleUser,
      });
    const identity = this.toExternalIdentity(providerIdentity);
    const linked = await this.authRepository.findIdentity(
      identity.provider,
      identity.providerSubject,
    );
    if (linked) {
      if (linked.user.role === SystemRole.ADMIN) {
        throw new UnauthorizedException("Método de acesso não permitido");
      }
      await this.authRepository.touchIdentity(linked.id);
      this.recordUserLogin(linked.user);
      return {
        status: "ok",
        auth: await this.createUserSession(
          linked.user,
          entry.value.rememberMe,
          input.context,
          input.browserBinding,
        ),
      };
    }

    const existing = await this.usersService.findByEmail(
      providerIdentity.email,
    );
    if (existing?.role === SystemRole.ADMIN) {
      throw new UnauthorizedException("Método de acesso não permitido");
    }
    if (existing?.emailVerifiedAt) {
      await this.createAndSendChallengeSafely(
        existing,
        "SOCIAL_LINK",
        `Conecte ${this.providerLabel(input.provider)}`,
        `Use este código para conectar ${this.providerLabel(input.provider)} à sua conta OrbMetrics.`,
      );
      const linkToken = await this.createOAuthLinkRecord({
        identity,
        rememberMe: entry.value.rememberMe,
        userId: existing.id,
      });
      return {
        status: "link_required",
        linkToken,
        provider: input.provider,
        maskedEmail: this.maskEmail(existing.email),
      };
    }

    const registrationToken = this.generateOpaqueToken();
    const registration: PendingOAuthRegistration = {
      identity,
      name: providerIdentity.name,
      rememberMe: entry.value.rememberMe,
      existingUnverifiedUserId: existing?.id,
      plan: entry.value.plan,
      billingInterval: entry.value.billingInterval,
      affiliateCode: entry.value.affiliateCode,
      timezone: entry.value.timezone,
    };
    await this.storeCacheRecord(
      this.oauthRegistrationKey(registrationToken),
      registration,
      OAUTH_PENDING_TTL_SECONDS,
    );
    return {
      status: "registration_required",
      registrationToken,
      provider: input.provider,
    };
  }

  async getOAuthRegistration(registrationToken: string) {
    const entry = await this.readCacheRecord<PendingOAuthRegistration>(
      this.oauthRegistrationKey(registrationToken),
    );
    if (!entry) throw new UnauthorizedException("Cadastro expirado");
    return {
      provider: entry.value.identity.provider,
      email: entry.value.identity.providerEmail,
      name: entry.value.name,
      isPrivateEmail: entry.value.identity.isPrivateEmail,
      plan: entry.value.plan ?? BillingPlan.PRO,
      billingInterval: entry.value.billingInterval ?? BillingInterval.MONTHLY,
      affiliateCode: entry.value.affiliateCode ?? null,
      timezone: entry.value.timezone ?? null,
    };
  }

  async completeOAuthRegistration(
    dto: CompleteOAuthDto,
    context: RequestContext,
  ): Promise<AuthenticatedResult> {
    const key = this.oauthRegistrationKey(dto.registrationToken);
    const entry = await this.readCacheRecord<PendingOAuthRegistration>(key);
    if (!entry) throw new UnauthorizedException("Cadastro expirado");

    const existingUser = entry.value.existingUnverifiedUserId
      ? await this.usersService.findById(entry.value.existingUnverifiedUserId)
      : undefined;
    const trial = await this.billingService.prepareTrial({
      plan: dto.plan ?? entry.value.plan ?? BillingPlan.PRO,
      billingInterval:
        dto.billingInterval ??
        entry.value.billingInterval ??
        BillingInterval.MONTHLY,
      affiliateCode: dto.affiliateCode ?? entry.value.affiliateCode,
      userCreatedAt: existingUser === null ? null : existingUser?.createdAt,
    });
    Object.assign(trial, { metaAttribution: { metaMarketingDisabled: dto.metaMarketingDisabled, metaSubjectId: dto.metaSubjectId, metaFbp: dto.metaFbp, metaFbc: dto.metaFbc, registrationRequest: context.metaRegistrationRequest } });
    await this.consumeCacheRecord(key, entry.raw);
    const phoneNumber = this.normalizePhoneNumber(dto.phoneNumber);
    let user: User;
    try {
      user = entry.value.existingUnverifiedUserId
        ? await this.authRepository.completeUnverifiedUserWithTrialAndIdentity(
            entry.value.existingUnverifiedUserId,
            {
              name: dto.name.trim(),
              phoneNumber,
              timezone: dto.timezone ?? entry.value.timezone,
            },
            trial,
            entry.value.identity,
          )
        : await this.authRepository.createUserWithTrialAndIdentity(
            {
              name: dto.name.trim(),
              email: entry.value.identity.providerEmail ?? "",
              phoneNumber,
              timezone: dto.timezone ?? entry.value.timezone,
            },
            trial,
            entry.value.identity,
          );
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("A identidade já está vinculada");
      }
      throw error;
    }

    await this.recordUserRegistration(user);
    return this.createUserSession(
      user,
      entry.value.rememberMe,
      context,
      dto.sessionBinding,
    );
  }

  async startOAuthExistingAccountLink(
    dto: StartOAuthLinkDto,
  ): Promise<{ linkToken: string; maskedEmail: string }> {
    const registration = await this.readCacheRecord<PendingOAuthRegistration>(
      this.oauthRegistrationKey(dto.registrationToken),
    );
    if (!registration) throw new UnauthorizedException("Cadastro expirado");

    const user = await this.usersService.findByEmail(dto.email);
    const validUser =
      user?.role === SystemRole.USER && user.emailVerifiedAt ? user : null;
    if (validUser) {
      await this.createAndSendChallengeSafely(
        validUser,
        "SOCIAL_LINK",
        `Conecte ${this.providerLabel(registration.value.identity.provider)}`,
        `Use este código para conectar ${this.providerLabel(registration.value.identity.provider)} à sua conta OrbMetrics.`,
      );
    }
    const linkToken = await this.createOAuthLinkRecord({
      identity: registration.value.identity,
      rememberMe: registration.value.rememberMe,
      userId: validUser?.id,
      registrationToken: dto.registrationToken,
    });
    return {
      linkToken,
      maskedEmail: this.maskEmail(normalizeEmail(dto.email)),
    };
  }

  async verifyOAuthLink(
    dto: VerifyOAuthLinkDto,
    context: RequestContext,
  ): Promise<AuthenticatedResult> {
    const key = this.oauthLinkKey(dto.linkToken);
    const entry = await this.readCacheRecord<PendingOAuthLink>(key);
    if (!entry || !entry.value.userId) {
      throw new UnauthorizedException("Código inválido ou expirado");
    }
    const user = await this.usersService.findById(entry.value.userId);
    if (!user || user.role === SystemRole.ADMIN) {
      throw new UnauthorizedException("Código inválido ou expirado");
    }
    await this.authChallengeService.verifyChallenge(
      user.id,
      "SOCIAL_LINK",
      dto.code,
    );

    if (entry.value.registrationToken) {
      const registrationKey = this.oauthRegistrationKey(
        entry.value.registrationToken,
      );
      const registration =
        await this.readCacheRecord<PendingOAuthRegistration>(registrationKey);
      if (!registration) throw new UnauthorizedException("Vínculo expirado");
      await this.consumeCacheRecord(registrationKey, registration.raw);
    }
    await this.consumeCacheRecord(key, entry.raw);

    try {
      await this.authRepository.linkIdentity(user.id, entry.value.identity);
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const linked = await this.authRepository.findIdentity(
          entry.value.identity.provider,
          entry.value.identity.providerSubject,
        );
        if (linked?.userId !== user.id) {
          throw new ConflictException("A identidade já está vinculada");
        }
      } else {
        throw error;
      }
    }
    this.recordUserLogin(user);
    return this.createUserSession(
      user,
      entry.value.rememberMe,
      context,
      dto.sessionBinding,
    );
  }

  async getMarketplaceAuthorizationUrl(
    userId: string,
    marketplace: Marketplace,
    authPurpose: "user_access" | "admin_access" | "support_access",
    companyId?: string,
  ): Promise<string> {
    if (authPurpose !== "user_access") {
      throw new ForbiddenException(
        "Modo suporte não pode iniciar conexão de marketplace",
      );
    }
    const integration = this.integrationsService.resolve(marketplace);
    const company = await this.companyService.resolveForConnection(
      userId,
      companyId,
    );
    const { state, pkceChallenge } = await this.issueMarketplaceOAuthState(
      userId,
      marketplace,
      company.id,
    );
    return integration.getAuthorizationUrl(state, pkceChallenge);
  }

  async connectMarketplace(
    stateToken: string,
    marketplace: Marketplace,
    code: string,
    callbackContext?: Pick<
      OAuthExchangeContext,
      "shopId" | "mainAccountId" | "query"
    >,
  ) {
    const flow = await this.consumeMarketplaceOAuthState(
      stateToken,
      marketplace,
    );
    return this.connectMarketplaceFromFlow(
      flow,
      marketplace,
      code,
      callbackContext,
    );
  }

  async completeMarketplaceCallback(
    marketplace: Marketplace,
    input: MarketplaceOAuthCallbackInput,
  ): Promise<MarketplaceConnectionOutcome> {
    const state = await this.consumeMarketplaceCallbackState(
      "CORE",
      marketplace,
      input.state,
    );
    if ("reason" in state) {
      return this.connectionError("CORE", marketplace, state.reason);
    }
    const { flow } = state;

    const providerReason = this.mapProviderCallbackError(input.providerError);
    if (providerReason) {
      if (providerReason === "UNEXPECTED") {
        this.logUnexpectedMarketplaceCallback("CORE", marketplace);
      }
      return this.connectionError("CORE", marketplace, providerReason);
    }
    if (!input.code) {
      this.logUnexpectedMarketplaceCallback("CORE", marketplace);
      return this.connectionError("CORE", marketplace, "UNEXPECTED");
    }

    try {
      const result = await this.connectMarketplaceFromFlow(
        flow,
        marketplace,
        input.code,
        {
          shopId: input.shopId,
          mainAccountId: input.mainAccountId,
          query: input.query,
        },
      );
      return {
        connectionSurface: "CORE",
        connectionResult: "SUCCESS",
        connectionReason: result.requiresTaxConfiguration
          ? "REQUIRES_TAX"
          : "CONNECTED",
        marketplace,
        marketplaceAccountId: result.marketplaceAccountId,
      };
    } catch (error: unknown) {
      return this.mapConnectionFailure("CORE", marketplace, error);
    }
  }

  private async connectMarketplaceFromFlow(
    flow: MarketplaceOAuthFlowRecord,
    marketplace: Marketplace,
    code: string,
    callbackContext?: Pick<
      OAuthExchangeContext,
      "shopId" | "mainAccountId" | "query"
    >,
  ) {
    const { marketplaceAccount, isNew } =
      await this.marketplaceAccountService.connectMarketplace(
        flow.userId,
        marketplace,
        code,
        flow.pkceVerifier,
        {
          code,
          codeVerifier: flow.pkceVerifier,
          shopId: callbackContext?.shopId ?? null,
          mainAccountId: callbackContext?.mainAccountId ?? null,
          query: callbackContext?.query,
        },
        flow.companyId,
      );

    await this.operationalEventsService.marketplaceConnected({
      userId: flow.userId,
      marketplaceAccountId: marketplaceAccount.id,
      marketplace,
      sellerName: marketplaceAccount.sellerName ?? null,
      isNew,
    });
    this.posthogService.capture({
      distinctId: flow.userId,
      event: POSTHOG_API_EVENTS.marketplaceConnected,
      properties: {
        owner_id: flow.userId,
        marketplace,
        marketplace_account_id: marketplaceAccount.id,
        seller_name: marketplaceAccount.sellerName ?? null,
        is_new: isNew,
        requires_tax_configuration:
          !marketplaceAccount.lastSyncAt &&
          marketplaceAccount.taxConfiguredAt === null,
      },
      groups: {
        owner: flow.userId,
        marketplace_account: marketplaceAccount.id,
      },
    });
    return {
      marketplaceAccountId: marketplaceAccount.id,
      marketplace,
      isNew,
      requiresTaxConfiguration:
        !marketplaceAccount.lastSyncAt &&
        marketplaceAccount.taxConfiguredAt === null,
      message: `${marketplace} conectado com sucesso`,
    };
  }

  async getMarketplaceAdsAuthorizationUrl(
    userId: string,
    marketplaceAccountId: string,
    authPurpose: "user_access" | "admin_access" | "support_access",
  ): Promise<string> {
    if (authPurpose !== "user_access") {
      throw new ForbiddenException(
        "Modo suporte não pode iniciar conexão Shopee Ads",
      );
    }
    await this.marketplaceAdsConnectionService.getStatusForUser(
      userId,
      marketplaceAccountId,
    );
    const account =
      await this.marketplaceAccountService.findById(marketplaceAccountId);
    if (
      !account ||
      account.marketplace !== Marketplace.SHOPEE ||
      !account.isActive ||
      account.actionRequiredReason ||
      account.billingSuspendedAt
    ) {
      throw new BadRequestException(
        "Conta Shopee base não está elegível para conectar Ads",
      );
    }
    const integration = this.integrationsService.resolve(Marketplace.SHOPEE);
    if (!integration.ads?.isConfigured()) {
      throw new ServiceUnavailableException(
        "Integração Shopee Ads não configurada",
      );
    }
    const state = await this.issueMarketplaceAdsOAuthState(
      userId,
      marketplaceAccountId,
    );
    return integration.ads.getAuthorizationUrl(state);
  }

  async connectMarketplaceAds(
    stateToken: string,
    code: string,
    shopId: string,
  ) {
    const flow = await this.consumeMarketplaceAdsOAuthState(stateToken);
    const connection =
      await this.marketplaceAdsConnectionService.connectShopeeAds(
        flow.marketplaceAccountId,
        code,
        { shopId },
      );
    await this.startShopeeAdsOnboarding(flow.marketplaceAccountId);
    return connection;
  }

  async completeMarketplaceAdsCallback(
    input: MarketplaceAdsOAuthCallbackInput,
  ): Promise<MarketplaceConnectionOutcome> {
    const marketplace = Marketplace.SHOPEE;
    const state = await this.consumeMarketplaceAdsCallbackState(input.state);
    if ("reason" in state) {
      return this.connectionError("ADS", marketplace, state.reason);
    }
    const { flow } = state;

    const providerReason = this.mapProviderCallbackError(input.providerError);
    if (providerReason) {
      if (providerReason === "UNEXPECTED") {
        this.logUnexpectedMarketplaceCallback("ADS", marketplace);
      }
      return this.connectionError(
        "ADS",
        marketplace,
        providerReason,
        flow.marketplaceAccountId,
      );
    }
    if (!input.code || !input.shopId) {
      this.logUnexpectedMarketplaceCallback("ADS", marketplace);
      return this.connectionError(
        "ADS",
        marketplace,
        "UNEXPECTED",
        flow.marketplaceAccountId,
      );
    }

    try {
      await this.marketplaceAdsConnectionService.connectShopeeAds(
        flow.marketplaceAccountId,
        input.code,
        { shopId: input.shopId },
      );
      await this.startShopeeAdsOnboarding(flow.marketplaceAccountId);
      return {
        connectionSurface: "ADS",
        connectionResult: "SUCCESS",
        connectionReason: "CONNECTED",
        marketplace,
        marketplaceAccountId: flow.marketplaceAccountId,
      };
    } catch (error: unknown) {
      return this.mapConnectionFailure(
        "ADS",
        marketplace,
        error,
        flow.marketplaceAccountId,
      );
    }
  }

  async getMarketplaceAdsStatus(
    userId: string,
    marketplaceAccountId: string,
    authPurpose: "user_access" | "admin_access" | "support_access",
  ) {
    if (authPurpose !== "user_access") {
      throw new ForbiddenException(
        "Modo suporte não pode consultar conexão Shopee Ads",
      );
    }
    return this.marketplaceAdsConnectionService.getStatusForUser(
      userId,
      marketplaceAccountId,
    );
  }

  async getMarketplaceAdsConnections(
    userId: string,
    authPurpose: "user_access" | "admin_access" | "support_access",
  ): Promise<MarketplaceAdsConnectionUserStatus[]> {
    if (authPurpose !== "user_access") {
      throw new ForbiddenException(
        "Modo suporte não pode consultar conexões Shopee Ads",
      );
    }
    return this.marketplaceAdsConnectionService.getStatusesForUser(userId);
  }

  async disconnectMarketplaceAds(
    userId: string,
    marketplaceAccountId: string,
    authPurpose: "user_access" | "admin_access" | "support_access",
  ): Promise<void> {
    if (authPurpose !== "user_access") {
      throw new ForbiddenException(
        "Modo suporte não pode desconectar Shopee Ads",
      );
    }
    await this.marketplaceAdsConnectionService.disconnect(
      userId,
      marketplaceAccountId,
    );
  }

  private async startShopeeAdsOnboarding(
    marketplaceAccountId: string,
  ): Promise<void> {
    try {
      await this.shopeeAdsOnboardingQueue.enqueue(marketplaceAccountId);
    } catch {
      this.logger.warn(
        `Shopee Ads onboarding enqueue failed account=${marketplaceAccountId}`,
      );
      try {
        await this.marketplaceAdsConnectionService.recordSyncFailure(
          marketplaceAccountId,
          "ADS_ONBOARDING_ENQUEUE_FAILED",
        );
      } catch {
        this.logger.warn(
          `Shopee Ads onboarding failure state could not be persisted account=${marketplaceAccountId}`,
        );
      }
    }
  }

  private async consumeMarketplaceCallbackState(
    surface: MarketplaceConnectionSurface,
    marketplace: Marketplace,
    stateToken?: string,
  ): Promise<OAuthStateConsumption<MarketplaceOAuthFlowRecord>> {
    if (!stateToken) return { reason: "STATE_EXPIRED" };
    try {
      return {
        flow: await this.consumeMarketplaceOAuthState(stateToken, marketplace),
      };
    } catch (error: unknown) {
      if (this.errorStatus(error) === HttpStatus.UNAUTHORIZED) {
        return { reason: "STATE_EXPIRED" };
      }
      this.logUnexpectedMarketplaceCallback(surface, marketplace);
      return { reason: "UNEXPECTED" };
    }
  }

  private async consumeMarketplaceAdsCallbackState(
    stateToken?: string,
  ): Promise<OAuthStateConsumption<MarketplaceAdsOAuthFlowRecord>> {
    if (!stateToken) return { reason: "STATE_EXPIRED" };
    try {
      return { flow: await this.consumeMarketplaceAdsOAuthState(stateToken) };
    } catch (error: unknown) {
      if (this.errorStatus(error) === HttpStatus.UNAUTHORIZED) {
        return { reason: "STATE_EXPIRED" };
      }
      this.logUnexpectedMarketplaceCallback("ADS", Marketplace.SHOPEE);
      return { reason: "UNEXPECTED" };
    }
  }

  private mapProviderCallbackError(
    providerError?: string,
  ): MarketplaceConnectionReason | null {
    if (!providerError) return null;
    const normalized = providerError.trim().toLowerCase();
    if (
      [
        "access_denied",
        "user_cancelled",
        "user_canceled",
        "cancelled",
        "canceled",
      ].includes(normalized)
    ) {
      return "USER_CANCELLED";
    }
    if (
      [
        "permission_denied",
        "insufficient_scope",
        "error_api_permission",
        "unauthorized_client",
      ].includes(normalized)
    ) {
      return "PERMISSION_DENIED";
    }
    if (
      [
        "account_ineligible",
        "shop_ineligible",
        "merchant_not_eligible",
      ].includes(normalized)
    ) {
      return "ACCOUNT_INELIGIBLE";
    }
    if (
      [
        "server_error",
        "temporarily_unavailable",
        "service_unavailable",
        "rate_limit",
        "error_rate_limit",
        "error_limit",
      ].includes(normalized)
    ) {
      return "PROVIDER_UNAVAILABLE";
    }
    return "UNEXPECTED";
  }

  private mapConnectionFailure(
    surface: MarketplaceConnectionSurface,
    marketplace: Marketplace,
    error: unknown,
    marketplaceAccountId?: string,
  ): MarketplaceConnectionOutcome {
    const httpStatus = this.errorStatus(error);
    if (error instanceof MarketplaceAdsShopMismatchError) {
      return this.connectionError(
        surface,
        marketplace,
        "SHOP_MISMATCH",
        marketplaceAccountId,
      );
    }
    if (
      error instanceof ShopeeAdsAuthenticationError ||
      httpStatus === HttpStatus.UNAUTHORIZED
    ) {
      return this.connectionError(
        surface,
        marketplace,
        "PERMISSION_DENIED",
        marketplaceAccountId,
      );
    }
    if (
      httpStatus === HttpStatus.NOT_FOUND ||
      httpStatus === HttpStatus.FORBIDDEN
    ) {
      return this.connectionError(
        surface,
        marketplace,
        "ACCOUNT_INELIGIBLE",
        marketplaceAccountId,
      );
    }
    if (
      error instanceof MarketplaceRateLimitError ||
      error instanceof ServiceUnavailableException ||
      (error instanceof ShopeeAdsApiError && error.retryable) ||
      httpStatus === HttpStatus.TOO_MANY_REQUESTS ||
      (httpStatus !== null && httpStatus >= HttpStatus.INTERNAL_SERVER_ERROR)
    ) {
      return this.connectionError(
        surface,
        marketplace,
        "PROVIDER_UNAVAILABLE",
        marketplaceAccountId,
      );
    }
    this.logUnexpectedMarketplaceCallback(surface, marketplace);
    return this.connectionError(
      surface,
      marketplace,
      "UNEXPECTED",
      marketplaceAccountId,
    );
  }

  private connectionError(
    connectionSurface: MarketplaceConnectionSurface,
    marketplace: Marketplace,
    connectionReason: MarketplaceConnectionReason,
    marketplaceAccountId?: string,
  ): MarketplaceConnectionOutcome {
    return {
      connectionSurface,
      connectionResult: "ERROR",
      connectionReason,
      marketplace,
      ...(marketplaceAccountId ? { marketplaceAccountId } : {}),
    };
  }

  private errorStatus(error: unknown): number | null {
    if (!error || typeof error !== "object") return null;
    if ("getStatus" in error && typeof error.getStatus === "function") {
      const status = error.getStatus();
      if (typeof status === "number") return status;
    }
    if (
      "response" in error &&
      error.response &&
      typeof error.response === "object" &&
      "status" in error.response &&
      typeof error.response.status === "number"
    ) {
      return error.response.status;
    }
    return null;
  }

  private logUnexpectedMarketplaceCallback(
    surface: MarketplaceConnectionSurface,
    marketplace: Marketplace,
  ): void {
    this.logger?.error(
      `Falha inesperada no callback OAuth [surface=${surface}] [marketplace=${marketplace}]`,
    );
  }

  private async createAndSendChallengeSafely(
    user: User,
    type: "EMAIL_VERIFICATION" | "LOGIN_CHALLENGE" | "SOCIAL_LINK",
    title: string,
    description: string,
    hideDeliveryFailures = false,
  ): Promise<void> {
    try {
      const code = await this.authChallengeService.createChallenge(
        user.id,
        type,
      );
      await this.notificationService.sendSensitiveEmailStrict(
        user.email,
        `${title} — OrbMetrics`,
        buildAccessCodeEmailHtml(user.name, code, title, description),
      );
    } catch (error: unknown) {
      if (
        error instanceof HttpException &&
        error.getStatus() === HttpStatus.TOO_MANY_REQUESTS
      ) {
        return;
      }
      if (hideDeliveryFailures) {
        this.logger.error("Falha ao entregar código público de autenticação");
        return;
      }
      throw new ServiceUnavailableException(
        "Não foi possível entregar o código de acesso",
      );
    }
  }

  private async createAndSendSubjectChallengeSafely(
    email: string,
    name: string,
    subjectHash: string,
    title: string,
    description: string,
  ): Promise<void> {
    try {
      const code = await this.authChallengeService.createSubjectChallenge(
        subjectHash,
        "EMAIL_VERIFICATION",
      );
      await this.notificationService.sendSensitiveEmailStrict(
        email,
        `${title} — OrbMetrics`,
        buildAccessCodeEmailHtml(name, code, title, description),
      );
    } catch (error: unknown) {
      if (
        error instanceof HttpException &&
        error.getStatus() === HttpStatus.TOO_MANY_REQUESTS
      ) {
        return;
      }
      this.logger.error("Falha ao entregar código público de cadastro");
    }
  }

  private async createEmailAttempt(
    record: EmailAttemptRecord,
    publicFlow: "login" | "registration" = record.mode === "registration"
      ? "registration"
      : "login",
  ): Promise<EmailChallengeResult> {
    const attemptToken = this.generateOpaqueToken();
    await this.storeCacheRecord(
      this.emailAttemptKey(attemptToken),
      record,
      EMAIL_ATTEMPT_TTL_SECONDS,
    );
    return {
      status: "challenge_required",
      flow: publicFlow,
      attemptToken,
    };
  }

  private async createAdminAttempt(
    userId: string,
  ): Promise<AdminChallengeResult> {
    const attemptToken = this.generateOpaqueToken();
    await this.storeCacheRecord(
      this.emailAttemptKey(attemptToken),
      { mode: "admin", userId, rememberMe: false } satisfies EmailAttemptRecord,
      EMAIL_ATTEMPT_TTL_SECONDS,
    );
    return { status: "challenge_required", attemptToken };
  }

  private async createOAuthLinkRecord(
    record: PendingOAuthLink,
  ): Promise<string> {
    const linkToken = this.generateOpaqueToken();
    await this.storeCacheRecord(
      this.oauthLinkKey(linkToken),
      record,
      OAUTH_PENDING_TTL_SECONDS,
    );
    return linkToken;
  }

  private async createUserSession(
    user: User,
    rememberMe: boolean,
    context: RequestContext,
    sessionBinding: string,
  ): Promise<AuthenticatedResult> {
    const now = Date.now();
    const idleTtl = rememberMe
      ? REMEMBERED_SESSION_IDLE_TTL_SECONDS
      : SESSION_IDLE_TTL_SECONDS;
    const absoluteTtl = rememberMe
      ? REMEMBERED_SESSION_ABSOLUTE_TTL_SECONDS
      : SESSION_IDLE_TTL_SECONDS;
    const idleExpiresAt = new Date(now + idleTtl * 1_000);
    const absoluteExpiresAt = new Date(now + absoluteTtl * 1_000);
    const refreshToken = this.generateOpaqueToken(48);
    const sessionId = await this.authRepository.createSession({
      userId: user.id,
      familyId: randomUUID(),
      rememberMe,
      idleExpiresAt,
      absoluteExpiresAt,
      refreshTokenHash: this.hashSecret(refreshToken),
      refreshTokenExpiresAt: idleExpiresAt,
      browserBindingHash: this.hashSecret(sessionBinding),
      userAgentHash: this.hashOptional(context.userAgent),
      ipHash: this.hashOptional(context.ip),
    });
    return {
      status: "ok",
      accessToken: this.issueUserJwt(user, sessionId),
      refreshToken,
      accessTokenMaxAgeSeconds: ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenMaxAgeSeconds: rememberMe ? idleTtl : null,
      user: this.safeUser(user),
    };
  }

  private issueUserJwt(user: User, sessionId: string): string {
    return this.jwtService.sign(
      {
        sub: user.id,
        sid: sessionId,
        purpose: "user_access",
        email: user.email,
        timezone: user.timezone,
        role: user.role,
      },
      {
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        issuer: "orbmetrics-api",
        audience: "orbmetrics-web",
      },
    );
  }

  private issueAdminJwt(user: User): string {
    return this.jwtService.sign(
      {
        sub: user.id,
        purpose: "admin_access",
        email: user.email,
        timezone: user.timezone,
        role: user.role,
      },
      {
        expiresIn: ADMIN_TOKEN_TTL_SECONDS,
        issuer: "orbmetrics-api",
        audience: "orbmetrics-admin",
      },
    );
  }

  private async recordUserRegistration(user: User): Promise<void> {
    await this.operationalEventsService.userRegistered({ userId: user.id });
    this.posthogService.identify({
      distinctId: user.id,
      properties: {
        $set: { name: user.name, email: user.email, timezone: user.timezone },
        $set_once: { first_seen: new Date().toISOString() },
      },
    });
    this.posthogService.capture({
      distinctId: user.id,
      event: POSTHOG_API_EVENTS.userRegistered,
      properties: { timezone: user.timezone, owner_id: user.id },
      groups: { owner: user.id },
    });
  }

  private recordUserLogin(user: User): void {
    this.posthogService.identify({
      distinctId: user.id,
      properties: { $set: { name: user.name, email: user.email } },
    });
    this.posthogService.capture({
      distinctId: user.id,
      event: POSTHOG_API_EVENTS.userLoggedIn,
    });
  }

  private toExternalIdentity(
    identity: ProviderIdentity,
  ): ExternalIdentityInput {
    return {
      provider: identity.provider,
      providerSubject: identity.subject,
      providerEmail: normalizeEmail(identity.email),
      emailVerified: identity.emailVerified,
      isPrivateEmail: identity.isPrivateEmail,
    };
  }

  private normalizePhoneNumber(value?: string | null): string | null {
    if (!value?.trim()) return null;
    const trimmed = value.trim();
    const digits = trimmed.replace(/\D/g, "");
    if (!digits) return null;
    return `${trimmed.startsWith("+") ? "+" : ""}${digits}`;
  }

  private safeUser(user: User): SafeAuthUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phoneNumber: user.phoneNumber ?? null,
      timezone: user.timezone,
      role: user.role,
    };
  }

  private providerLabel(provider: AuthProvider): string {
    return provider === AuthProvider.GOOGLE ? "Google" : "Apple";
  }

  private maskEmail(email: string): string {
    const [local, domain] = email.split("@");
    if (!local || !domain) return "seu e-mail";
    return `${local.slice(0, 1)}***@${domain}`;
  }

  private generateOpaqueToken(bytes = 32): string {
    return randomBytes(bytes).toString("base64url");
  }

  private deriveRefreshReplacement(
    refreshToken: string,
    sessionBinding: string,
  ): string {
    return createHmac("sha384", this.authHmacKey())
      .update("refresh-rotation", "utf8")
      .update("\0", "utf8")
      .update(refreshToken, "utf8")
      .update("\0", "utf8")
      .update(sessionBinding, "utf8")
      .digest("base64url");
  }

  private generatePkceVerifier(): string {
    return this.generateOpaqueToken(48);
  }

  private buildPkceChallenge(verifier: string): string {
    return createHash("sha256").update(verifier).digest("base64url");
  }

  private hashSecret(value: string): string {
    return createHash("sha256").update(value).digest("hex");
  }

  private hashOptional(value: string): string | undefined {
    return value
      ? this.hashProtectedIdentifier("session-metadata", value)
      : undefined;
  }

  private hashProtectedIdentifier(domain: string, value: string): string {
    return createHmac("sha256", this.authHmacKey())
      .update(domain, "utf8")
      .update("\0", "utf8")
      .update(value, "utf8")
      .digest("hex");
  }

  private authHmacKey(): string | Buffer {
    const configuredKey = process.env.AUTH_CHALLENGE_HMAC_KEY;
    if (configuredKey && Buffer.byteLength(configuredKey, "utf8") < 32) {
      throw new Error(
        "AUTH_CHALLENGE_HMAC_KEY deve conter pelo menos 32 bytes",
      );
    }
    if (!configuredKey && process.env.NODE_ENV === "production") {
      throw new Error("AUTH_CHALLENGE_HMAC_KEY não configurada");
    }
    return configuredKey ?? DEVELOPMENT_EPHEMERAL_METADATA_HMAC_KEY;
  }

  private safeEqual(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);
    return (
      leftBuffer.length === rightBuffer.length &&
      timingSafeEqual(leftBuffer, rightBuffer)
    );
  }

  private serializeRecord(value: unknown): string {
    return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
  }

  private deserializeRecord<T>(raw: string): T {
    try {
      return JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as T;
    } catch {
      throw new UnauthorizedException("Fluxo de autenticação inválido");
    }
  }

  private async storeCacheRecord(
    key: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    const stored = await this.cacheService.setIfAbsentRaw(
      key,
      this.serializeRecord(value),
      ttlSeconds,
    );
    if (!stored)
      throw new BadRequestException("Não foi possível iniciar o fluxo");
  }

  private async readCacheRecord<T>(
    key: string,
  ): Promise<{ raw: string; value: T } | null> {
    const raw = await this.cacheService.get<string>(key);
    if (!raw || typeof raw !== "string") return null;
    return { raw, value: this.deserializeRecord<T>(raw) };
  }

  private async consumeCacheRecord(key: string, raw: string): Promise<void> {
    const consumed = await this.cacheService.deleteIfMatchesRaw(key, raw);
    if (!consumed)
      throw new UnauthorizedException("Fluxo expirado ou já utilizado");
  }

  private emailAttemptKey(token: string): string {
    return `${EMAIL_ATTEMPT_PREFIX}:${this.hashSecret(token)}`;
  }

  private oauthFlowKey(provider: AuthProvider, state: string): string {
    return `${OAUTH_FLOW_PREFIX}:${provider}:${this.hashSecret(state)}`;
  }

  private oauthRegistrationKey(token: string): string {
    return `${OAUTH_REGISTRATION_PREFIX}:${this.hashSecret(token)}`;
  }

  private oauthLinkKey(token: string): string {
    return `${OAUTH_LINK_PREFIX}:${this.hashSecret(token)}`;
  }

  private async issueMarketplaceOAuthState(
    userId: string,
    marketplace: Marketplace,
    companyId?: string,
  ): Promise<IssuedMarketplaceOAuthFlow> {
    const jti = randomUUID();
    const cacheKey = this.buildMarketplaceOAuthStateCacheKey(marketplace, jti);
    const pkceVerifier = this.generatePkceVerifier();
    const flowRecord: MarketplaceOAuthFlowRecord = {
      userId,
      authPurpose: "user_access",
      pkceVerifier,
      companyId,
    };
    const stored = await this.cacheService.setIfAbsentRaw(
      cacheKey,
      this.serializeRecord(flowRecord),
      MARKETPLACE_OAUTH_STATE_TTL_SECONDS,
    );
    if (!stored)
      throw new BadRequestException("Não foi possível iniciar a autorização");
    return {
      state: this.jwtService.sign(
        {
          purpose: "marketplace_oauth",
          authPurpose: "user_access",
          marketplace,
          jti,
        } satisfies MarketplaceOAuthStatePayload,
        { expiresIn: `${MARKETPLACE_OAUTH_STATE_TTL_SECONDS}s` },
      ),
      pkceChallenge: this.buildPkceChallenge(pkceVerifier),
    };
  }

  private async consumeMarketplaceOAuthState(
    stateToken: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceOAuthFlowRecord> {
    let payload: MarketplaceOAuthStatePayload;
    try {
      payload =
        this.jwtService.verify<MarketplaceOAuthStatePayload>(stateToken);
    } catch {
      throw new UnauthorizedException("State OAuth inválido ou expirado");
    }
    if (
      payload.purpose !== "marketplace_oauth" ||
      payload.authPurpose !== "user_access" ||
      payload.marketplace !== marketplace ||
      !payload.jti
    ) {
      throw new UnauthorizedException("State OAuth inválido");
    }
    const cacheKey = this.buildMarketplaceOAuthStateCacheKey(
      payload.marketplace,
      payload.jti,
    );
    const entry =
      await this.readCacheRecord<MarketplaceOAuthFlowRecord>(cacheKey);
    if (!entry)
      throw new UnauthorizedException("State OAuth expirado ou já utilizado");
    await this.consumeCacheRecord(cacheKey, entry.raw);
    if (
      entry.value.authPurpose !== "user_access" ||
      !entry.value.userId ||
      !entry.value.pkceVerifier
    ) {
      throw new UnauthorizedException("State OAuth inválido");
    }
    return entry.value;
  }

  private buildMarketplaceOAuthStateCacheKey(
    marketplace: Marketplace,
    jti: string,
  ): string {
    return `${MARKETPLACE_OAUTH_STATE_PREFIX}:${marketplace}:${jti}`;
  }

  private async issueMarketplaceAdsOAuthState(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<string> {
    const jti = randomUUID();
    const cacheKey = `${MARKETPLACE_ADS_OAUTH_STATE_PREFIX}:${jti}`;
    const record: MarketplaceAdsOAuthFlowRecord = {
      userId,
      marketplaceAccountId,
      authPurpose: "user_access",
    };
    const stored = await this.cacheService.setIfAbsentRaw(
      cacheKey,
      this.serializeRecord(record),
      MARKETPLACE_OAUTH_STATE_TTL_SECONDS,
    );
    if (!stored) {
      throw new BadRequestException(
        "Não foi possível iniciar a autorização Ads",
      );
    }
    return this.jwtService.sign(
      {
        purpose: "marketplace_ads_oauth",
        authPurpose: "user_access",
        marketplace: Marketplace.SHOPEE,
        jti,
      } satisfies MarketplaceAdsOAuthStatePayload,
      { expiresIn: `${MARKETPLACE_OAUTH_STATE_TTL_SECONDS}s` },
    );
  }

  private async consumeMarketplaceAdsOAuthState(
    stateToken: string,
  ): Promise<MarketplaceAdsOAuthFlowRecord> {
    let payload: MarketplaceAdsOAuthStatePayload;
    try {
      payload =
        this.jwtService.verify<MarketplaceAdsOAuthStatePayload>(stateToken);
    } catch {
      throw new UnauthorizedException("State OAuth Ads inválido ou expirado");
    }
    if (
      payload.purpose !== "marketplace_ads_oauth" ||
      payload.authPurpose !== "user_access" ||
      payload.marketplace !== Marketplace.SHOPEE ||
      !payload.jti
    ) {
      throw new UnauthorizedException("State OAuth Ads inválido");
    }
    const cacheKey = `${MARKETPLACE_ADS_OAUTH_STATE_PREFIX}:${payload.jti}`;
    const entry =
      await this.readCacheRecord<MarketplaceAdsOAuthFlowRecord>(cacheKey);
    if (!entry) {
      throw new UnauthorizedException(
        "State OAuth Ads expirado ou já utilizado",
      );
    }
    await this.consumeCacheRecord(cacheKey, entry.raw);
    if (
      entry.value.authPurpose !== "user_access" ||
      !entry.value.userId ||
      !entry.value.marketplaceAccountId
    ) {
      throw new UnauthorizedException("State OAuth Ads inválido");
    }
    return entry.value;
  }
}

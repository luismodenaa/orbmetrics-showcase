import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthProvider } from "@prisma/client";
import axios, { type AxiosResponse } from "axios";
import {
  createPrivateKey,
  createPublicKey,
  sign as signBytes,
  timingSafeEqual,
  verify as verifyBytes,
  type JsonWebKeyInput,
} from "crypto";

type JsonWebKey = JsonWebKeyInput["key"] & { kid?: string; kty?: string };

const GOOGLE_AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = new Set([
  "https://accounts.google.com",
  "accounts.google.com",
]);
const APPLE_AUTHORIZATION_ENDPOINT = "https://appleid.apple.com/auth/authorize";
const APPLE_TOKEN_ENDPOINT = "https://appleid.apple.com/auth/token";
const APPLE_JWKS_URI = "https://appleid.apple.com/auth/keys";
const APPLE_ISSUER = "https://appleid.apple.com";
const HTTP_TIMEOUT_MS = 8_000;
const JWKS_CACHE_MS = 60 * 60 * 1_000;
const JWT_CLOCK_SKEW_SECONDS = 60;

type JwksCacheEntry = { expiresAt: number; keys: JsonWebKey[] };

type IdTokenClaims = Record<string, unknown> & {
  iss?: string;
  sub?: string;
  aud?: string | string[];
  azp?: string;
  exp?: number;
  iat?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
  name?: string;
  is_private_email?: boolean | string;
};

export type ProviderIdentity = {
  provider: AuthProvider;
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  isPrivateEmail: boolean;
};

@Injectable()
export class OAuthProviderService {
  private readonly logger = new Logger(OAuthProviderService.name);
  private readonly jwksCache = new Map<AuthProvider, JwksCacheEntry>();

  isEnabled(provider: AuthProvider): boolean {
    if (provider === AuthProvider.GOOGLE) {
      return Boolean(
        this.env("GOOGLE_OAUTH_CLIENT_ID") &&
          this.env("GOOGLE_OAUTH_CLIENT_SECRET") &&
          this.env("GOOGLE_OAUTH_REDIRECT_URI"),
      );
    }
    return Boolean(
      this.env("APPLE_OAUTH_ENABLED") === "true" &&
        this.env("APPLE_OAUTH_CLIENT_ID") &&
        this.env("APPLE_OAUTH_TEAM_ID") &&
        this.env("APPLE_OAUTH_KEY_ID") &&
        this.env("APPLE_OAUTH_PRIVATE_KEY") &&
        this.env("APPLE_OAUTH_REDIRECT_URI"),
    );
  }

  buildAuthorizationUrl(input: {
    provider: AuthProvider;
    state: string;
    nonce: string;
    pkceChallenge?: string;
  }): string {
    this.assertEnabled(input.provider);
    if (input.provider === AuthProvider.GOOGLE) {
      const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
      url.search = new URLSearchParams({
        client_id: this.requireEnv("GOOGLE_OAUTH_CLIENT_ID"),
        redirect_uri: this.requireEnv("GOOGLE_OAUTH_REDIRECT_URI"),
        response_type: "code",
        scope: "openid email profile",
        state: input.state,
        nonce: input.nonce,
        code_challenge: input.pkceChallenge ?? "",
        code_challenge_method: "S256",
        prompt: "select_account",
      }).toString();
      return url.toString();
    }

    const url = new URL(APPLE_AUTHORIZATION_ENDPOINT);
    url.search = new URLSearchParams({
      client_id: this.requireEnv("APPLE_OAUTH_CLIENT_ID"),
      redirect_uri: this.requireEnv("APPLE_OAUTH_REDIRECT_URI"),
      response_type: "code",
      response_mode: "form_post",
      scope: "name email",
      state: input.state,
      nonce: input.nonce,
    }).toString();
    return url.toString();
  }

  async exchangeAuthorizationCode(input: {
    provider: AuthProvider;
    code: string;
    nonce: string;
    pkceVerifier?: string;
    appleUser?: string;
  }): Promise<ProviderIdentity> {
    this.assertEnabled(input.provider);
    const idToken =
      input.provider === AuthProvider.GOOGLE
        ? await this.exchangeGoogleCode(input.code, input.pkceVerifier)
        : await this.exchangeAppleCode(input.code);
    const claims = await this.verifyIdToken(
      input.provider,
      idToken,
      input.nonce,
    );

    const subject = typeof claims.sub === "string" ? claims.sub.trim() : "";
    const email = typeof claims.email === "string" ? claims.email.trim() : "";
    const emailVerified =
      claims.email_verified === true || claims.email_verified === "true";
    if (
      !subject ||
      subject.length > 255 ||
      !email ||
      email.length > 255 ||
      !email.includes("@") ||
      !emailVerified
    ) {
      throw new UnauthorizedException("Identidade externa inválida");
    }

    const appleName =
      input.provider === AuthProvider.APPLE
        ? this.parseAppleName(input.appleUser)
        : null;
    return {
      provider: input.provider,
      subject,
      email,
      emailVerified,
      name:
        appleName ??
        (typeof claims.name === "string" && claims.name.trim()
          ? claims.name.trim()
          : null),
      isPrivateEmail:
        claims.is_private_email === true ||
        claims.is_private_email === "true" ||
        email.endsWith("@privaterelay.appleid.com") ||
        email.endsWith("@private.icloud.com"),
    };
  }

  private async exchangeGoogleCode(
    code: string,
    pkceVerifier?: string,
  ): Promise<string> {
    if (!pkceVerifier) throw new UnauthorizedException("Fluxo OAuth inválido");
    try {
      const response = await axios.post(
        GOOGLE_TOKEN_ENDPOINT,
        new URLSearchParams({
          code,
          client_id: this.requireEnv("GOOGLE_OAUTH_CLIENT_ID"),
          client_secret: this.requireEnv("GOOGLE_OAUTH_CLIENT_SECRET"),
          redirect_uri: this.requireEnv("GOOGLE_OAUTH_REDIRECT_URI"),
          grant_type: "authorization_code",
          code_verifier: pkceVerifier,
        }).toString(),
        this.tokenRequestConfig(),
      );
      return this.requireIdToken(response.data);
    } catch (error: unknown) {
      this.rethrowSanitizedProviderError(AuthProvider.GOOGLE, error);
    }
  }

  private async exchangeAppleCode(code: string): Promise<string> {
    try {
      const clientId = this.requireEnv("APPLE_OAUTH_CLIENT_ID");
      const response = await axios.post(
        APPLE_TOKEN_ENDPOINT,
        new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: this.buildAppleClientSecret(clientId),
          redirect_uri: this.requireEnv("APPLE_OAUTH_REDIRECT_URI"),
          grant_type: "authorization_code",
        }).toString(),
        this.tokenRequestConfig(),
      );
      return this.requireIdToken(response.data);
    } catch (error: unknown) {
      this.rethrowSanitizedProviderError(AuthProvider.APPLE, error);
    }
  }

  private tokenRequestConfig() {
    return {
      timeout: HTTP_TIMEOUT_MS,
      maxRedirects: 0,
      maxContentLength: 1_000_000,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    };
  }

  private async verifyIdToken(
    provider: AuthProvider,
    token: string,
    expectedNonce: string,
  ): Promise<IdTokenClaims> {
    const parts = token.split(".");
    if (parts.length !== 3) throw new UnauthorizedException("Token externo inválido");
    const header = this.decodeJwtPart(parts[0]);
    const claims = this.decodeJwtPart(parts[1]) as IdTokenClaims;
    if (header.alg !== "RS256" || typeof header.kid !== "string") {
      throw new UnauthorizedException("Token externo inválido");
    }

    const key = await this.getSigningKey(provider, header.kid);
    const verified = verifyBytes(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      createPublicKey({ key, format: "jwk" }),
      Buffer.from(parts[2], "base64url"),
    );
    if (!verified) throw new UnauthorizedException("Token externo inválido");

    const issuerValid =
      provider === AuthProvider.GOOGLE
        ? typeof claims.iss === "string" && GOOGLE_ISSUERS.has(claims.iss)
        : claims.iss === APPLE_ISSUER;
    const audience =
      provider === AuthProvider.GOOGLE
        ? this.requireEnv("GOOGLE_OAUTH_CLIENT_ID")
        : this.requireEnv("APPLE_OAUTH_CLIENT_ID");
    const now = Math.floor(Date.now() / 1_000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (
      !issuerValid ||
      !audiences.includes(audience) ||
      (audiences.length > 1 && claims.azp !== audience) ||
      (typeof claims.azp === "string" && claims.azp !== audience) ||
      typeof claims.exp !== "number" ||
      claims.exp <= now - JWT_CLOCK_SKEW_SECONDS ||
      typeof claims.iat !== "number" ||
      claims.iat < now - 10 * 60 - JWT_CLOCK_SKEW_SECONDS ||
      claims.iat > now + JWT_CLOCK_SKEW_SECONDS ||
      typeof claims.nonce !== "string" ||
      !this.safeEqual(claims.nonce, expectedNonce)
    ) {
      throw new UnauthorizedException("Token externo inválido");
    }
    return claims;
  }

  private async getSigningKey(
    provider: AuthProvider,
    kid: string,
  ): Promise<JsonWebKey> {
    const now = Date.now();
    let cached = this.jwksCache.get(provider);
    if (!cached || cached.expiresAt <= now) {
      const url = provider === AuthProvider.GOOGLE ? GOOGLE_JWKS_URI : APPLE_JWKS_URI;
      let response: AxiosResponse<{ keys?: unknown }>;
      try {
        response = await axios.get(url, {
          timeout: HTTP_TIMEOUT_MS,
          maxRedirects: 0,
          maxContentLength: 1_000_000,
        });
      } catch {
        throw new ServiceUnavailableException(
          "Provedor de identidade indisponível",
        );
      }
      const keys = Array.isArray(response.data.keys)
        ? (response.data.keys as JsonWebKey[]).filter(
            (key) => key && key.kty === "RSA" && typeof key.kid === "string",
          )
        : [];
      if (keys.length === 0 || keys.length > 20) {
        throw new ServiceUnavailableException("Provedor de identidade indisponível");
      }
      cached = { keys, expiresAt: now + JWKS_CACHE_MS };
      this.jwksCache.set(provider, cached);
    }

    const key = cached.keys.find((candidate) => candidate.kid === kid);
    if (!key) {
      this.jwksCache.delete(provider);
      throw new UnauthorizedException("Token externo inválido");
    }
    return key;
  }

  private buildAppleClientSecret(clientId: string): string {
    const now = Math.floor(Date.now() / 1_000);
    const header = this.encodeJwtPart({
      alg: "ES256",
      kid: this.requireEnv("APPLE_OAUTH_KEY_ID"),
      typ: "JWT",
    });
    const payload = this.encodeJwtPart({
      iss: this.requireEnv("APPLE_OAUTH_TEAM_ID"),
      iat: now,
      exp: now + 5 * 60,
      aud: APPLE_ISSUER,
      sub: clientId,
    });
    const signingInput = `${header}.${payload}`;
    const privateKeyValue = this.requireEnv("APPLE_OAUTH_PRIVATE_KEY").replace(
      /\\n/g,
      "\n",
    );
    const signature = signBytes("sha256", Buffer.from(signingInput), {
      key: createPrivateKey(privateKeyValue),
      dsaEncoding: "ieee-p1363",
    });
    return `${signingInput}.${signature.toString("base64url")}`;
  }

  private parseAppleName(raw?: string): string | null {
    if (!raw || raw.length > 4_096) return null;
    try {
      const parsed = JSON.parse(raw) as {
        name?: { firstName?: unknown; lastName?: unknown };
      };
      const names = [parsed.name?.firstName, parsed.name?.lastName]
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean);
      return names.length > 0 ? names.join(" ").slice(0, 100) : null;
    } catch {
      return null;
    }
  }

  private requireIdToken(data: unknown): string {
    if (!data || typeof data !== "object") {
      throw new UnauthorizedException("Resposta OAuth inválida");
    }
    const token = (data as { id_token?: unknown }).id_token;
    if (typeof token !== "string" || token.length > 20_000) {
      throw new UnauthorizedException("Resposta OAuth inválida");
    }
    return token;
  }

  private decodeJwtPart(part: string): Record<string, unknown> {
    try {
      const parsed = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      return parsed as Record<string, unknown>;
    } catch {
      throw new UnauthorizedException("Token externo inválido");
    }
  }

  private encodeJwtPart(value: Record<string, unknown>): string {
    return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
  }

  private safeEqual(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);
    return (
      leftBuffer.length === rightBuffer.length &&
      timingSafeEqual(leftBuffer, rightBuffer)
    );
  }

  private rethrowSanitizedProviderError(
    provider: AuthProvider,
    error: unknown,
  ): never {
    if (
      error instanceof UnauthorizedException ||
      error instanceof ServiceUnavailableException
    ) {
      throw error;
    }
    if (
      axios.isAxiosError(error) &&
      typeof error.response?.status === "number" &&
      error.response.status >= 400 &&
      error.response.status < 500
    ) {
      this.logger.warn("OAuth token exchange rejected", {
        provider,
        upstreamStatus: error.response.status,
        providerError: this.providerErrorCode(error.response.data),
      });
      throw new UnauthorizedException("Código OAuth inválido ou expirado");
    }
    this.logger.error("OAuth token exchange unavailable", {
      provider,
      axiosCode: axios.isAxiosError(error) ? error.code : undefined,
      upstreamStatus: axios.isAxiosError(error)
        ? error.response?.status
        : undefined,
    });
    throw new ServiceUnavailableException(
      "Provedor de identidade indisponível",
    );
  }

  private providerErrorCode(data: unknown): string {
    if (!data || typeof data !== "object") return "unknown";
    const code = (data as { error?: unknown }).error;
    return typeof code === "string" && /^[a-z_]{1,64}$/.test(code)
      ? code
      : "unknown";
  }

  private assertEnabled(provider: AuthProvider): void {
    if (!this.isEnabled(provider)) {
      throw new ServiceUnavailableException("Método de acesso indisponível");
    }
  }

  private env(name: string): string | undefined {
    const value = process.env[name]?.trim();
    return value || undefined;
  }

  private requireEnv(name: string): string {
    const value = this.env(name);
    if (!value) throw new ServiceUnavailableException("Método de acesso indisponível");
    return value;
  }
}

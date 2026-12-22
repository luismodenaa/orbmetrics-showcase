import { BadRequestException, Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import type { IWebPushService } from "./interfaces/i-web-push.service";
import { WebPushRepository } from "./web-push.repository";
import type {
  WebPushInstallationInput,
  WebPushPublicConfig,
  WebPushStatus,
  WebPushSubscriptionInput,
} from "./web-push.types";

const INSTALLATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i;
const ALLOWED_PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
  "push.apple.com",
] as const;

@Injectable()
export class WebPushService implements IWebPushService {
  constructor(private readonly repository: WebPushRepository) {}

  getPublicConfig(): WebPushPublicConfig {
    const publicKey = process.env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim() || null;
    const keyId = process.env.WEB_PUSH_VAPID_KEY_ID?.trim() || null;
    const enabled =
      process.env.WEB_PUSH_ENABLED === "true" &&
      Boolean(publicKey) &&
      Boolean(keyId);
    return { enabled, publicKey: enabled ? publicKey : null, keyId: enabled ? keyId : null };
  }

  async recordInstallation(
    userId: string,
    input: WebPushInstallationInput,
  ): Promise<WebPushStatus> {
    const installationIdHash = this.hashInstallationId(input.installationId);
    await this.repository.upsertInstallation(userId, installationIdHash, input);
    return this.getStatus(userId, input.installationId);
  }

  async subscribe(
    userId: string,
    input: WebPushSubscriptionInput,
  ): Promise<WebPushStatus> {
    const config = this.getPublicConfig();
    if (!config.enabled || !config.keyId) {
      throw new BadRequestException("Web Push não está habilitado no servidor");
    }
    this.validateEndpoint(input.endpoint);
    this.validateSubscriptionKeys(input.keys);

    const installationIdHash = this.hashInstallationId(input.installationId);
    await this.repository.upsertInstallation(userId, installationIdHash, input);
    await this.repository.upsertSubscription(
      userId,
      installationIdHash,
      this.sha256(input.endpoint),
      input,
      config.keyId,
    );
    return this.getStatus(userId, input.installationId);
  }

  async unsubscribe(userId: string, installationId: string): Promise<void> {
    await this.repository.revokeInstallationSubscription(
      userId,
      this.hashInstallationId(installationId),
    );
  }

  async getStatus(
    userId: string,
    installationId?: string,
  ): Promise<WebPushStatus> {
    const config = this.getPublicConfig();
    const result = await this.repository.getStatus(
      userId,
      installationId ? this.hashInstallationId(installationId) : undefined,
    );
    return {
      enabled: config.enabled,
      supportedByServer: config.enabled,
      displayMode: result.installation?.displayMode ?? null,
      platform: result.installation?.platform ?? null,
      permission: result.installation?.pushPermission ?? null,
      activeSubscription: result.activeSubscriptions > 0,
      lastSeenAt: result.installation?.lastSeenAt ?? null,
    };
  }

  private hashInstallationId(installationId: string): string {
    const normalized = installationId.trim();
    if (
      normalized.length > 128 ||
      !INSTALLATION_ID_PATTERN.test(normalized)
    ) {
      throw new BadRequestException("Identificador de instalação inválido");
    }
    return this.sha256(normalized);
  }

  private validateEndpoint(endpoint: string): void {
    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      throw new BadRequestException("Endpoint de push inválido");
    }
    if (url.protocol !== "https:" || url.username || url.password) {
      throw new BadRequestException("Endpoint de push inválido");
    }
    const hostname = url.hostname.toLowerCase();
    const allowed = ALLOWED_PUSH_HOST_SUFFIXES.some(
      (suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`),
    );
    if (!allowed) {
      throw new BadRequestException("Provedor de push não permitido");
    }
  }

  private validateSubscriptionKeys(keys: {
    p256dh: string;
    auth: string;
  }): void {
    if (
      keys.p256dh.length < 32 ||
      keys.p256dh.length > 512 ||
      keys.auth.length < 8 ||
      keys.auth.length > 256
    ) {
      throw new BadRequestException("Chaves da assinatura de push inválidas");
    }
  }

  private sha256(value: string): string {
    return createHash("sha256").update(value).digest("hex");
  }
}

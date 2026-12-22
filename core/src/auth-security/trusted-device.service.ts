import { Injectable } from "@nestjs/common";
import * as crypto from "crypto";
import { TrustedDeviceRepository } from "./trusted-device.repository";
import type {
  ITrustedDeviceService,
  TrustEvaluationResult,
  GeoContext,
} from "./interfaces/i-trusted-device.service";

const TRUST_EXPIRY_DAYS = 60;
const TOKEN_BYTES = 48; // 96-char hex string

@Injectable()
export class TrustedDeviceService implements ITrustedDeviceService {
  constructor(
    private readonly trustedDeviceRepository: TrustedDeviceRepository,
  ) {}

  generateToken(): string {
    return crypto.randomBytes(TOKEN_BYTES).toString("hex");
  }

  hashToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
  }

  hashIp(ip: string): string {
    return crypto.createHash("sha256").update(ip).digest("hex");
  }

  async evaluateTrust(
    tokenHash: string,
    currentCountry: string | undefined,
    userId: string,
  ): Promise<TrustEvaluationResult> {
    const device = await this.trustedDeviceRepository.findByTokenHash(tokenHash);

    if (!device) return { trusted: false };
    if (device.userId !== userId) return { trusted: false };
    if (device.revokedAt) return { trusted: false };
    if (device.expiresAt <= new Date()) return { trusted: false };

    // Country mismatch triggers a new challenge; city-only changes are allowed
    if (
      currentCountry &&
      device.lastCountry &&
      device.lastCountry !== currentCountry
    ) {
      return { trusted: false };
    }

    return { trusted: true, deviceId: device.id };
  }

  async registerDevice(
    userId: string,
    token: string,
    userAgent: string | undefined,
    ip: string,
    geo: GeoContext,
  ): Promise<void> {
    const tokenHash = this.hashToken(token);
    const userAgentHash = userAgent
      ? crypto.createHash("sha256").update(userAgent).digest("hex")
      : undefined;
    const ipHash = ip ? this.hashIp(ip) : undefined;
    const expiresAt = new Date(
      Date.now() + TRUST_EXPIRY_DAYS * 24 * 60 * 60 * 1000,
    );

    await this.trustedDeviceRepository.create({
      userId,
      tokenHash,
      userAgentHash,
      expiresAt,
      lastIpHash: ipHash,
      lastCountry: geo.country,
      lastRegion: geo.region,
      lastCity: geo.city,
    });
  }

  async renewDevice(deviceId: string, ip: string, geo: GeoContext): Promise<void> {
    const ipHash = ip ? this.hashIp(ip) : undefined;
    const expiresAt = new Date(
      Date.now() + TRUST_EXPIRY_DAYS * 24 * 60 * 60 * 1000,
    );

    await this.trustedDeviceRepository.update(deviceId, {
      lastSeenAt: new Date(),
      expiresAt,
      lastIpHash: ipHash,
      lastCountry: geo.country,
      lastRegion: geo.region,
      lastCity: geo.city,
    });
  }

  revokeAllByUserId(userId: string): Promise<void> {
    return this.trustedDeviceRepository.revokeAllByUserId(userId);
  }
}

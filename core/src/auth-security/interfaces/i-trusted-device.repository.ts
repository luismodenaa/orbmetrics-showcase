import type { TrustedDevice } from "@prisma/client";

export type { TrustedDevice };

export type CreateTrustedDeviceData = {
  userId: string;
  tokenHash: string;
  userAgentHash?: string;
  expiresAt: Date;
  lastIpHash?: string;
  lastCountry?: string;
  lastRegion?: string;
  lastCity?: string;
};

export type UpdateTrustedDeviceData = {
  tokenHash?: string;
  lastSeenAt?: Date;
  lastIpHash?: string;
  lastCountry?: string;
  lastRegion?: string;
  lastCity?: string;
  expiresAt?: Date;
  revokedAt?: Date;
};

export interface ITrustedDeviceRepository {
  create(data: CreateTrustedDeviceData): Promise<TrustedDevice>;
  findByTokenHash(tokenHash: string): Promise<TrustedDevice | null>;
  findByUserId(userId: string): Promise<TrustedDevice[]>;
  update(id: string, data: UpdateTrustedDeviceData): Promise<TrustedDevice>;
  revokeAllByUserId(userId: string): Promise<void>;
}

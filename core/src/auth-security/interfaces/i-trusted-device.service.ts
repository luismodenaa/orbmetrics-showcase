export type TrustEvaluationResult =
  | { trusted: true; deviceId: string }
  | { trusted: false };

export type GeoContext = {
  country?: string;
  region?: string;
  city?: string;
};

export interface ITrustedDeviceService {
  /** Generates a cryptographically random device token (plain text). */
  generateToken(): string;

  /** SHA-256 hash of a token — used before storage or lookup. */
  hashToken(token: string): string;

  /** SHA-256 hash of an IP address — stored instead of the raw IP. */
  hashIp(ip: string): string;

  /**
   * Evaluates whether a device token is currently trusted.
   * Returns trusted=false when: not found, revoked, expired, or country mismatch.
   * City-only changes do NOT revoke trust.
   */
  evaluateTrust(
    tokenHash: string,
    currentCountry: string | undefined,
    userId: string,
  ): Promise<TrustEvaluationResult>;

  /**
   * Registers a new trusted device for the user.
   * Trust expires in 60 days.
   */
  registerDevice(
    userId: string,
    token: string,
    userAgent: string | undefined,
    ip: string,
    geo: GeoContext,
  ): Promise<void>;

  /**
   * Updates last-seen metadata and refreshes the expiry window (60 days from now).
   */
  renewDevice(deviceId: string, ip: string, geo: GeoContext): Promise<void>;

  /**
   * Revokes all trusted devices for a user.
   * Called after a password reset to invalidate all existing sessions.
   */
  revokeAllByUserId(userId: string): Promise<void>;
}

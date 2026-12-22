import { Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "crypto";
import { CacheService } from "@orbmetrics/core";

export interface SyncCapacityLease {
  key: string;
  token: string;
}

type SyncCapacityDomain = "items_family" | "ads_history" | "ads_audit";

@Injectable()
export class SyncCapacityService {
  private readonly logger = new Logger(SyncCapacityService.name);
  private static readonly HISTORICAL_TTL_SECONDS = 15 * 60;
  private static readonly DOMAIN_TTL_SECONDS = 10 * 60;

  constructor(private readonly cacheService: CacheService) {}

  async acquireHistoricalLease(
    marketplaceAccountId: string,
    owner: string,
  ): Promise<SyncCapacityLease | null> {
    const key = this.historicalKey(marketplaceAccountId);
    const token = `${owner}:${randomUUID()}`;
    const acquired = await this.cacheService.setIfAbsentRaw(
      key,
      token,
      SyncCapacityService.HISTORICAL_TTL_SECONDS,
    );

    if (!acquired) {
      this.logger.debug(
        `[sync-capacity] historical lease ocupado para conta ${marketplaceAccountId} owner=${owner}`,
      );
      return null;
    }

    return { key, token };
  }

  async acquireDomainLease(
    domain: SyncCapacityDomain,
    owner: string,
  ): Promise<SyncCapacityLease | null> {
    const key = this.domainKey(domain);
    const cooldownKey = this.domainCooldownKey(domain);
    const cooldownActive = await this.cacheService.get<string>(cooldownKey);
    if (cooldownActive) {
      this.logger.debug(
        `[sync-capacity] domain cooldown ativo domain=${domain} owner=${owner}`,
      );
      return null;
    }
    const token = `${owner}:${randomUUID()}`;
    const acquired = await this.cacheService.setIfAbsentRaw(
      key,
      token,
      SyncCapacityService.DOMAIN_TTL_SECONDS,
    );

    if (!acquired) {
      this.logger.debug(
        `[sync-capacity] domain lease ocupado domain=${domain} owner=${owner}`,
      );
      return null;
    }

    return { key, token };
  }

  async releaseDomainLease(
    domain: SyncCapacityDomain,
    lease: SyncCapacityLease | null,
    cooldownMs = 0,
  ): Promise<void> {
    if (!lease) return;
    await this.cacheService.deleteIfMatchesRaw(lease.key, lease.token);
    if (cooldownMs > 0) {
      await this.cacheService.setIfAbsentRaw(
        this.domainCooldownKey(domain),
        `${lease.token}:cooldown`,
        Math.max(1, Math.ceil(cooldownMs / 1000)),
      );
    }
  }

  async release(lease: SyncCapacityLease | null): Promise<void> {
    if (!lease) return;
    await this.cacheService.deleteIfMatchesRaw(lease.key, lease.token);
  }

  private historicalKey(marketplaceAccountId: string): string {
    return `sync:lease:historical:${marketplaceAccountId}`;
  }

  private domainKey(domain: SyncCapacityDomain): string {
    return `sync:lease:domain:${domain}`;
  }

  private domainCooldownKey(domain: SyncCapacityDomain): string {
    return `sync:cooldown:domain:${domain}`;
  }
}

import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PostHog } from "posthog-node";

type PosthogGroups = Record<string, string | number>;

@Injectable()
export class PosthogService implements OnModuleDestroy {
  private readonly client: PostHog | null;
  private readonly identifiedGroups = new Set<string>();

  constructor() {
    const enabled = envBoolean("POSTHOG_ENABLED");
    const apiKey = process.env.POSTHOG_API_KEY?.trim() ?? "";
    const host = process.env.POSTHOG_HOST;

    this.client =
      enabled && apiKey
        ? new PostHog(apiKey, {
            ...(host ? { host } : {}),
            enableExceptionAutocapture: true,
          })
        : null;
  }

  getClient(): PostHog | null {
    return this.client;
  }

  capture(params: {
    distinctId?: string;
    event: string;
    properties?: Record<string, unknown>;
    groups?: PosthogGroups;
  }): void {
    if (!this.client) return;

    const groups = this.resolveGroups(params.groups, params.properties);
    this.identifyGroups(groups, params.properties);
    this.client.capture({
      ...params,
      groups,
      properties: {
        source: "api",
        ...params.properties,
      },
    });
  }

  captureForUser(params: {
    user: {
      id: string;
      ownerId?: string | null;
      ownerName?: string | null;
      isMember?: boolean | null;
    };
    event: string;
    properties?: Record<string, unknown>;
    groups?: PosthogGroups;
  }): void {
    const ownerId = params.user.ownerId ?? params.user.id;
    this.capture({
      distinctId: params.user.id,
      event: params.event,
      properties: {
        ...params.properties,
        owner_id: ownerId,
        actor_user_id: params.user.id,
        actor_is_member: Boolean(params.user.isMember),
      },
      groups: {
        owner: ownerId,
        ...params.groups,
      },
    });
  }

  identify(params: {
    distinctId: string;
    properties?: Record<string, unknown>;
  }): void {
    if (!this.client) return;
    this.client.identify(params);
  }

  groupIdentify(params: {
    groupType: string;
    groupKey: string;
    properties?: Record<string, unknown>;
  }): void {
    if (!this.client) return;
    this.client.groupIdentify(params);
  }

  captureException(
    error: unknown,
    distinctId?: string,
    additionalProperties?: Record<string, unknown>,
  ): void {
    if (!this.client) return;
    this.client.captureException(error, distinctId, additionalProperties);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.shutdown();
  }

  private resolveGroups(
    groups: PosthogGroups | undefined,
    properties: Record<string, unknown> | undefined,
  ): PosthogGroups | undefined {
    const resolved: PosthogGroups = { ...(groups ?? {}) };
    const ownerId = properties?.owner_id;
    const marketplaceAccountId = properties?.marketplace_account_id;

    if (!resolved.owner && isGroupKey(ownerId)) {
      resolved.owner = ownerId;
    }
    if (!resolved.marketplace_account && isGroupKey(marketplaceAccountId)) {
      resolved.marketplace_account = marketplaceAccountId;
    }

    return Object.keys(resolved).length > 0 ? resolved : undefined;
  }

  private identifyGroups(
    groups: PosthogGroups | undefined,
    properties: Record<string, unknown> | undefined,
  ): void {
    if (!this.client || !groups) return;

    this.rememberGroup("owner", groups.owner, {
      owner_id: groups.owner,
      owner_name: properties?.owner_name,
    });
    this.rememberGroup("marketplace_account", groups.marketplace_account, {
      marketplace_account_id: groups.marketplace_account,
      marketplace: properties?.marketplace,
      seller_name: properties?.seller_name,
    });
  }

  private rememberGroup(
    groupType: string,
    groupKey: string | number | undefined,
    properties: Record<string, unknown>,
  ): void {
    if (!this.client || !isGroupKey(groupKey)) return;

    const key = `${groupType}:${String(groupKey)}`;
    if (this.identifiedGroups.has(key)) return;

    if (this.identifiedGroups.size > 5000) {
      this.identifiedGroups.clear();
    }

    this.identifiedGroups.add(key);
    this.client.groupIdentify({
      groupType,
      groupKey: String(groupKey),
      properties: sanitizeGroupProperties(properties),
    });
  }
}

function envBoolean(name: string): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  return value === "true" || value === "1" || value === "yes" || value === "on";
}

function isGroupKey(value: unknown): value is string | number {
  return (
    (typeof value === "string" && value.trim().length > 0) ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function sanitizeGroupProperties(
  properties: Record<string, unknown>,
): Record<string, string | number | boolean> {
  const sanitized: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

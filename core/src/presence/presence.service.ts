import { Injectable } from "@nestjs/common";
import { CacheService } from "../cache/cache.service";

const PRESENCE_KEY_PREFIX = "presence:connection";
const PRESENCE_TTL_SECONDS = 90;

export type PresenceConnectionInput = {
  connectionId: string;
  userId: string;
  email: string;
  isMember: boolean;
  ownerId?: string | null;
  ownerName?: string | null;
  path?: string | null;
  userAgent?: string | null;
  ip?: string | null;
};

export type PresenceConnection = PresenceConnectionInput & {
  connectedAt: string;
  lastSeenAt: string;
};

export type ActivePresenceUser = {
  id: string;
  email: string;
  isMember: boolean;
  ownerId: string | null;
  ownerName: string | null;
  activeConnections: number;
  connectedAt: string;
  lastSeenAt: string;
  currentPaths: string[];
  userAgents: string[];
  ips: string[];
};

@Injectable()
export class PresenceService {
  constructor(private readonly cacheService: CacheService) {}

  async connect(input: PresenceConnectionInput): Promise<void> {
    const now = new Date().toISOString();
    await this.cacheService.set(
      this.connectionKey(input.connectionId),
      {
        ...input,
        path: normalizePath(input.path),
        userAgent: normalizeText(input.userAgent),
        ip: normalizeText(input.ip),
        ownerId: input.ownerId ?? null,
        ownerName: input.ownerName ?? null,
        connectedAt: now,
        lastSeenAt: now,
      } satisfies PresenceConnection,
      PRESENCE_TTL_SECONDS,
    );
  }

  async touchConnection(
    connectionId: string,
    path?: string | null,
  ): Promise<void> {
    const key = this.connectionKey(connectionId);
    const connection = await this.cacheService.get<PresenceConnection>(key);
    if (!connection) return;

    await this.cacheService.set(
      key,
      {
        ...connection,
        path: normalizePath(path) ?? connection.path ?? null,
        lastSeenAt: new Date().toISOString(),
      },
      PRESENCE_TTL_SECONDS,
    );
  }

  async disconnectConnection(connectionId: string): Promise<void> {
    await this.cacheService.del(this.connectionKey(connectionId));
  }

  async listConnections(): Promise<PresenceConnection[]> {
    const keys = await this.cacheService.scanKeys(`${PRESENCE_KEY_PREFIX}:*`);
    if (keys.length === 0) return [];

    const rows = await Promise.all(
      keys.map((key) => this.cacheService.get<PresenceConnection>(key)),
    );

    return rows.filter((row): row is PresenceConnection => Boolean(row));
  }

  async listActiveUsers(): Promise<ActivePresenceUser[]> {
    const connections = await this.listConnections();
    const grouped = new Map<string, PresenceConnection[]>();

    for (const connection of connections) {
      const current = grouped.get(connection.userId) ?? [];
      current.push(connection);
      grouped.set(connection.userId, current);
    }

    return Array.from(grouped.entries())
      .map(([userId, rows]) => this.mapActiveUser(userId, rows))
      .sort(
        (a, b) =>
          new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
      );
  }

  private mapActiveUser(
    userId: string,
    connections: PresenceConnection[],
  ): ActivePresenceUser {
    const sortedBySeen = [...connections].sort(
      (a, b) =>
        new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
    );
    const latest = sortedBySeen[0];
    const connectedAt = connections.reduce((earliest, connection) =>
      new Date(connection.connectedAt).getTime() < new Date(earliest).getTime()
        ? connection.connectedAt
        : earliest,
    latest.connectedAt);

    return {
      id: userId,
      email: latest.email,
      isMember: latest.isMember,
      ownerId: latest.ownerId ?? null,
      ownerName: latest.ownerName ?? null,
      activeConnections: connections.length,
      connectedAt,
      lastSeenAt: latest.lastSeenAt,
      currentPaths: uniqueValues(connections.map((row) => row.path)),
      userAgents: uniqueValues(connections.map((row) => row.userAgent)),
      ips: uniqueValues(connections.map((row) => row.ip)),
    };
  }

  private connectionKey(connectionId: string): string {
    return `${PRESENCE_KEY_PREFIX}:${connectionId}`;
  }
}

function normalizePath(path?: string | null): string | null {
  if (!path) return null;
  const trimmed = path.trim();
  if (!trimmed.startsWith("/")) return null;
  return trimmed.slice(0, 180);
}

function normalizeText(value?: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, 240) : null;
}

function uniqueValues(values: Array<string | null | undefined>): string[] {
  return Array.from(
    new Set(values.filter((value): value is string => Boolean(value))),
  );
}

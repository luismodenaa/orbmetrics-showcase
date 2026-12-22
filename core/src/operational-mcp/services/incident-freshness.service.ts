import { IIncidentFreshnessService } from "../interfaces/i-incident-freshness.service";
import { Inject, Injectable } from "@nestjs/common";
import type { Marketplace } from "@prisma/client";
import { OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS } from "../../operational-sync-failures/operational-sync-failure.types";
import { SYNC_QUEUES } from "../../sync/sync-queue-names";
import {
  IIncidentFreshnessRepository,
  INCIDENT_FRESHNESS_REPOSITORY,
} from "../interfaces/i-incident-freshness.repository";
import {
  safeOperationalClassification,
  safeOperationalEvent,
  safeOperationalPhase,
  safeOperationalVersion,
} from "../helpers/safe-output";
import {
  type FreshnessDomain,
  type IncidentFilter,
  type FreshnessFilter,
  type IncidentMarketplace,
} from "../interfaces/incident-freshness.types";

const DAY = 86_400_000;
const MAX_WINDOW = 7 * DAY;
const SAMPLE = 50;
const SAFE_MARKETPLACES = new Set(["MERCADO_LIVRE", "SHOPEE", "AMAZON", "MAGALU"]);
const SAFE_DOMAINS = new Set<FreshnessDomain>(["sales", "items", "visits", "ads"]);
const SAFE_SOURCES = new Set([
  "orbmetrics-api",
  "orbmetrics-workers",
  "orbmetrics-workers-heavy",
  "orbmetrics-workers-realtime",
  "orbmetrics-crawler",
  "api",
  "workers",
  "scheduler",
]);
const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const SAFE_QUEUES = new Set<string>(Object.values(SYNC_QUEUES));
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const INVALID = "Invalid operational incident/freshness input";

function plain(value: unknown): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error(INVALID);
  }
  const keys = Reflect.ownKeys(value);
  if (keys.some((k) => typeof k !== "string")) {
    throw new Error(INVALID);
  }
  for (const key of keys as string[]) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      throw new Error(INVALID);
    }
  }
  return value as Record<string, unknown>;
}
function date(value: unknown): Date {
  if (typeof value !== "string" || !ISO.test(value)) {
    throw new Error(INVALID);
  }
  const result = new Date(value);
  if (!Number.isFinite(result.getTime()) || result.toISOString() !== value) {
    throw new Error(INVALID);
  }
  return result;
}
function exactId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !ID.test(value) ||
    /(?:token|secret|password|email|cookie|bearer)/i.test(value)
  ) {
    throw new Error(INVALID);
  }
  return value;
}
function safeQueue(value: unknown): string | null {
  return typeof value === "string" && SAFE_QUEUES.has(value) ? value : null;
}
function safeSource(value: unknown): string | null {
  return typeof value === "string" && SAFE_SOURCES.has(value) ? value : null;
}
function parseIncident(input: unknown, now: Date): IncidentFilter {
  const x = plain(input);
  if (
    Object.keys(x).some((k) => !["from", "to", "queueName", "marketplace"].includes(k)) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new Error(INVALID);
  }
  const to = x.to === undefined ? now : date(x.to);
  const from = x.from === undefined ? new Date(to.getTime() - DAY) : date(x.from);
  if (from >= to || to > now || to.getTime() - from.getTime() > MAX_WINDOW) {
    throw new Error(INVALID);
  }
  let queueName: string | undefined;
  if (x.queueName !== undefined) {
    if (
      typeof x.queueName !== "string" ||
      x.queueName.length > 128 ||
      !SAFE_QUEUES.has(x.queueName)
    ) {
      throw new Error(INVALID);
    }
    queueName = x.queueName;
  }
  let marketplace: IncidentMarketplace | undefined;
  if (x.marketplace !== undefined) {
    if (typeof x.marketplace !== "string" || !SAFE_MARKETPLACES.has(x.marketplace)) {
      throw new Error(INVALID);
    }
    marketplace = x.marketplace as IncidentMarketplace;
  }
  return { from, to, queueName, marketplace };
}
function parseFreshness(input: unknown): FreshnessFilter {
  const x = plain(input);
  if (Object.keys(x).some((k) => !["marketplaceAccountId", "domain"].includes(k))) {
    throw new Error(INVALID);
  }
  const marketplaceAccountId =
    x.marketplaceAccountId === undefined ? undefined : exactId(x.marketplaceAccountId);
  let domain: FreshnessDomain | undefined;
  if (x.domain !== undefined) {
    if (typeof x.domain !== "string" || !SAFE_DOMAINS.has(x.domain as FreshnessDomain)) {
      throw new Error(INVALID);
    }
    domain = x.domain as FreshnessDomain;
  }
  return { marketplaceAccountId, domain };
}
function envelope(now: Date, period: { from: Date; to: Date }, sources: string[]) {
  return {
    observedAt: now.toISOString(),
    period: { from: period.from.toISOString(), to: period.to.toISOString() },
    sources,
    facts: [] as string[],
    hypotheses: [] as string[],
    nextSteps: [] as string[],
  };
}

@Injectable()
export class IncidentFreshnessService implements IIncidentFreshnessService {
  constructor(
    @Inject(INCIDENT_FRESHNESS_REPOSITORY)
    private readonly repository: IIncidentFreshnessRepository,
  ) {}

  async incidentSummary(input: unknown, now = new Date()) {
    const filter = parseIncident(input, now);
    const base = envelope(now, filter, [
      "WorkerJobExecution",
      "SyncEvent",
      "OperationalSyncFailure",
    ]);
    try {
      const raw = await this.repository.incidentEvidence(filter);
      const jobs = raw.jobs.slice(0, SAMPLE),
        sync = raw.syncEvents.slice(0, SAMPLE),
        failures = raw.failures.slice(0, SAMPLE);
      const rows = [
        ...jobs.map((r) => ({
          at: r.startedAt,
          status: r.status,
          queueName: r.queueName,
          marketplace: r.marketplace,
          account: r.marketplaceAccountId,
          source: r.source,
          version: r.serviceVersion,
          phase: r.phase,
          event: null,
        })),
        ...sync.map((r) => ({
          at: r.createdAt,
          status: r.status,
          queueName: r.queueName,
          marketplace: r.marketplace,
          account: r.marketplaceAccountId,
          source: r.source,
          version: null,
          phase: r.phase,
          event: r.eventType,
        })),
        ...failures.map((r) => ({
          at: r.lastSeenAt,
          status: r.status,
          queueName: r.queueName,
          marketplace: r.marketplace,
          account: r.marketplaceAccountId,
          source: r.source,
          version: null,
          phase: r.phase,
          event: null,
        })),
      ];
      const timestamps = rows
        .map((r) => r.at)
        .filter((d): d is Date => d instanceof Date && Number.isFinite(d.getTime()))
        .sort((a, b) => a.getTime() - b.getTime());
      const queues = [
        ...new Set(rows.map((r) => safeQueue(r.queueName)).filter((v): v is string => v !== null)),
      ].slice(0, SAMPLE);
      const marketplaces = [
        ...new Set(
          rows
            .map((r) =>
              typeof r.marketplace === "string" && SAFE_MARKETPLACES.has(r.marketplace)
                ? r.marketplace
                : null,
            )
            .filter((v): v is Marketplace => v !== null),
        ),
      ].slice(0, SAMPLE);
      const services = [
        ...new Set(rows.map((r) => safeSource(r.source)).filter((v): v is string => v !== null)),
      ].slice(0, SAMPLE);
      const versions = [
        ...new Set(
          jobs
            .map((r) => safeOperationalVersion(r.serviceVersion))
            .filter((v): v is string => v !== null),
        ),
      ].slice(0, SAMPLE);
      const phases = [
        ...new Set(
          rows.map((r) => safeOperationalPhase(r.phase)).filter((v): v is string => v !== null),
        ),
      ].slice(0, SAMPLE);
      const eventTypes = [
        ...new Set(
          sync.map((r) => safeOperationalEvent(r.eventType)).filter((v): v is string => v !== null),
        ),
      ].slice(0, SAMPLE);
      const accounts = new Set(
        rows
          .map((r) => (typeof r.account === "string" && ID.test(r.account) ? r.account : null))
          .filter((v): v is string => v !== null),
      );
      const affectedAccounts = new Set(
        [
          ...jobs.filter((r) => r.status === "failed").map((r) => r.marketplaceAccountId),
          ...sync.filter((r) => r.status === "failed").map((r) => r.marketplaceAccountId),
          ...failures.map((r) => r.marketplaceAccountId),
        ].filter((v): v is string => typeof v === "string" && ID.test(v)),
      );
      const classes = new Map<string, number>();
      for (const r of failures) {
        const c = safeOperationalClassification(r.classification);
        if (c) {
          classes.set(c, (classes.get(c) ?? 0) + 1);
        }
      }
      const truncated =
        raw.jobs.length > SAMPLE || raw.syncEvents.length > SAMPLE || raw.failures.length > SAMPLE;
      const observedFailed =
        jobs.some((r) => r.status === "failed") ||
        sync.some((r) => r.status === "failed") ||
        failures.some((r) => r.status === "pending_manual" || r.status === "retrying_manual");
      const sampledCount = jobs.length + sync.length + failures.length;
      return {
        ...base,
        status: sampledCount ? (observedFailed ? "degraded" : "unknown") : "unknown",
        facts: sampledCount
          ? [`${sampledCount} evidências persistidas observadas (amostra limitada por fonte).`]
          : [],
        hypotheses: [],
        nextSteps: sampledCount
          ? [
              "Compare a janela com mudanças de versão e a telemetria de fila; coincidência temporal não estabelece causa.",
            ]
          : [],
        data: {
          sampledBySource: {
            workerJobs: jobs.length,
            syncEvents: sync.length,
            failureSnapshots: failures.length,
          },
          sampleLimitPerSource: SAMPLE,
          affectedAccountsInSample: affectedAccounts.size,
          observedAccountsInSample: accounts.size,
          coverage: truncated ? "TRUNCATED_SAMPLE" : "COMPLETE_WITHIN_QUERY_CAP",
          firstObservedAt: timestamps[0]?.toISOString() ?? null,
          lastObservedAt: timestamps[timestamps.length - 1]?.toISOString() ?? null,
          queues,
          marketplaces,
          services,
          correlatedVersions: versions,
          phases,
          eventTypes,
          failureClassCountsInSample: [...classes.entries()].map(([classification, count]) => ({
            classification,
            count,
          })),
          mutableFailureSnapshots: failures.length,
          probableIncidentStartAt: null,
          note: "OperationalSyncFailure.lastSeenAt is the last observation of a mutable row, not a transition. Earliest sampled evidence is not proof of incident onset.",
        },
        ...(truncated ? { truncated: true } : {}),
      };
    } catch {
      return {
        ...base,
        status: "unavailable",
        facts: [],
        hypotheses: [],
        nextSteps: [],
        reason: "DATABASE_UNAVAILABLE",
        data: null,
      };
    }
  }

  async dataFreshness(input: unknown, now = new Date()) {
    const filter = parseFreshness(input);
    if (!Number.isFinite(now.getTime())) {
      throw new Error(INVALID);
    }
    const period = { from: now, to: now };
    const base = envelope(
      now,
      period,
      filter.domain
        ? [sourceName(filter.domain)]
        : ["DailyRevenueSnapshot", "ItemPerformanceSnapshot", "DailyAdSnapshot"],
    );
    const domains = filter.domain
      ? [filter.domain]
      : (["sales", "items", "visits", "ads"] as FreshnessDomain[]);
    try {
      const data = [] as Array<Record<string, unknown>>;
      let any = false;
      for (const domain of domains) {
        const rows = await this.repository.snapshotRows(domain, filter);
        const sampled = rows.slice(0, SAMPLE);
        const latestRow = sampled.reduce<(typeof sampled)[number] | null>((best, row) => {
          const candidate =
            domain === "visits" && "visitsMeasuredAt" in row ? row.visitsMeasuredAt : row.date;
          const current = best
            ? domain === "visits" && "visitsMeasuredAt" in best
              ? best.visitsMeasuredAt
              : best.date
            : null;
          return candidate instanceof Date &&
            Number.isFinite(candidate.getTime()) &&
            (!current || candidate > current)
            ? row
            : best;
        }, null);
        const latest = latestRow
          ? domain === "visits" && "visitsMeasuredAt" in latestRow
            ? latestRow.visitsMeasuredAt
            : latestRow.date
          : null;
        const marketplaces = [
          ...new Set(
            sampled
              .map((r) =>
                typeof r.marketplace === "string" && SAFE_MARKETPLACES.has(r.marketplace)
                  ? r.marketplace
                  : null,
              )
              .filter((v): v is Marketplace => v !== null),
          ),
        ];
        const truncated = rows.length > SAMPLE;
        any ||= sampled.length > 0;
        data.push({
          domain,
          status: "unknown",
          source: sourceName(domain),
          latestDataAt: latest instanceof Date ? latest.toISOString() : null,
          latestSnapshotUpdatedAt:
            latestRow &&
            latestRow.updatedAt instanceof Date &&
            Number.isFinite(latestRow.updatedAt.getTime())
              ? latestRow.updatedAt.toISOString()
              : null,
          sampledRows: sampled.length,
          sampledAccounts: new Set(sampled.map((r) => r.marketplaceAccountId)).size,
          marketplaces,
          sampleLimit: SAMPLE,
          ...(truncated ? { truncated: true } : {}),
          expectedLag: domain === "ads" ? "D-1_CONSOLIDATED_DAY" : "NOT_DEFINED_BY_SOURCE_CONTRACT",
          lagAssessment: "unknown",
          timeSemantics:
            domain === "visits"
              ? "visitsMeasuredAt is a measurement instant; date is a snapshot day key."
              : domain === "ads"
                ? "date is a UTC-midnight day key and consolidated Ads data is D-1 or earlier."
                : "date is a UTC-midnight key; revenue/item days follow the user timezone and that timezone is not exposed here.",
        });
      }
      return {
        ...base,
        status: "unknown" as const,
        facts: any
          ? [
              "Snapshot persistido mais recente observado por domínio; data de snapshot não prova coleta no instante observado.",
            ]
          : [],
        hypotheses: [],
        nextSteps: any
          ? [
              "Compare a data observada com o contrato do domínio e confirme a última coleta no processo responsável.",
            ]
          : [],
        data,
        ...(data.some((d) => d.truncated === true) ? { truncated: true } : {}),
      };
    } catch {
      return {
        ...base,
        status: "unavailable",
        facts: [],
        hypotheses: [],
        nextSteps: [],
        reason: "DATABASE_UNAVAILABLE",
        data: null,
      };
    }
  }
}
function sourceName(domain: FreshnessDomain): string {
  return domain === "sales"
    ? "DailyRevenueSnapshot"
    : domain === "ads"
      ? "DailyAdSnapshot"
      : "ItemPerformanceSnapshot";
}

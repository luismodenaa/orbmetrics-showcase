import { IResourceTelemetryService } from "../interfaces/i-resource-telemetry.service";
import { Inject, Injectable } from "@nestjs/common";
import {
  OPERATIONAL_RESOURCE_SERVICES,
  metricsEnvelope,
  parseMetricsInput,
} from "../helpers/metrics-input";
import { safeOperationalId, safeOperationalVersion } from "../helpers/safe-output";
import {
  IResourceTelemetryRepository,
  RESOURCE_TELEMETRY_REPOSITORY,
} from "../interfaces/i-resource-telemetry.repository";
import { ResourceSample } from "../interfaces/resource-telemetry.types";

const MAX_SAMPLES = 50;
const MICROS_PER_SECOND = 1_000_000;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

type SampleGroup = { service: string; instanceId: string; startedAt: Date; rows: ResourceSample[] };

function safeNumber(value: bigint): number | null {
  return value >= 0n && value <= MAX_SAFE_BIGINT ? Number(value) : null;
}

@Injectable()
export class ResourceTelemetryService implements IResourceTelemetryService {
  constructor(
    @Inject(RESOURCE_TELEMETRY_REPOSITORY)
    private readonly repository: IResourceTelemetryRepository,
  ) {}

  async resourceHealth(input: unknown, now = new Date()) {
    const { from, to, limit, service } = parseMetricsInput(input, "resource", now);
    const envelope = metricsEnvelope(now, from, to, ["OperationalResourceSample"]);
    try {
      const samples = await this.repository.findSamples({
        from,
        to,
        limit: MAX_SAMPLES + 1,
        service,
      });
      const truncated = samples.length > limit;
      const retained = samples
        .slice(0, limit)
        .sort((a, b) => a.sampledAt.getTime() - b.sampledAt.getTime() || a.id.localeCompare(b.id));
      if (retained.length === 0) {
        return {
          ...envelope,
          status: "unavailable" as const,
          facts: ["Não há amostras de processo no período consultado."],
          hypotheses: [],
          nextSteps: [
            "Ative a coleta externa para o serviço e aguarde pelo menos duas amostras do mesmo processo.",
          ],
          data: { reason: "NO_RESOURCE_SAMPLES" as const, sampleCount: 0, truncated: false },
        };
      }

      const groups = new Map<string, SampleGroup>();
      for (const row of retained) {
        const start = row.startedAt.toISOString();
        const key = `${row.service}\0${row.instanceId}\0${start}`;
        const group = groups.get(key) ?? {
          service: row.service,
          instanceId: row.instanceId,
          startedAt: row.startedAt,
          rows: [],
        };
        group.rows.push(row);
        groups.set(key, group);
      }

      const processes = [...groups.values()].map((group) => {
        const rows = group.rows;
        const first = rows[0];
        const last = rows[rows.length - 1];
        let cpuPercent: number | null = null;
        let cpuStatus: "observed" | "unknown" = "unknown";
        if (rows.length >= 2) {
          const previous = rows[rows.length - 2];
          const elapsed = last.elapsedMicros - previous.elapsedMicros;
          const user = last.cpuUserMicros - previous.cpuUserMicros;
          const system = last.cpuSystemMicros - previous.cpuSystemMicros;
          if (
            elapsed > 0n &&
            user >= 0n &&
            system >= 0n &&
            elapsed <= MAX_SAFE_BIGINT &&
            user <= MAX_SAFE_BIGINT &&
            system <= MAX_SAFE_BIGINT &&
            user + system <= MAX_SAFE_BIGINT
          ) {
            cpuPercent = (Number(user + system) / Number(elapsed)) * 100;
            cpuStatus = "observed";
          }
        }
        const firstRss = safeNumber(first.rssBytes),
          lastRss = safeNumber(last.rssBytes);
        const firstHeap = safeNumber(first.heapUsedBytes),
          lastHeap = safeNumber(last.heapUsedBytes);
        const safeService =
          OPERATIONAL_RESOURCE_SERVICES.find((value) => value === group.service) ?? null;
        return {
          service: safeService,
          instanceId: safeOperationalId(group.instanceId),
          startedAt: group.startedAt.toISOString(),
          serviceVersion: safeOperationalVersion(last.serviceVersion),
          firstSampleAt: first.sampledAt.toISOString(),
          lastSampleAt: last.sampledAt.toISOString(),
          sampleCount: rows.length,
          cpu: {
            percent: cpuPercent !== null && Number.isFinite(cpuPercent) ? cpuPercent : null,
            status: cpuStatus,
            scope: "PROCESS_NOT_HOST_OR_CONTAINER" as const,
          },
          memory: {
            rssBytes: lastRss,
            heapUsedBytes: lastHeap,
            heapTotalBytes: safeNumber(last.heapTotalBytes),
            rssDeltaBytes: firstRss !== null && lastRss !== null ? lastRss - firstRss : null,
            heapUsedDeltaBytes:
              firstHeap !== null && lastHeap !== null ? lastHeap - firstHeap : null,
          },
        };
      });
      const startsByService = new Map<string, Set<string>>();
      for (const row of retained) {
        const starts = startsByService.get(row.service) ?? new Set<string>();
        starts.add(row.startedAt.toISOString());
        startsByService.set(row.service, starts);
      }
      const observedProcessStarts = [...startsByService.values()].reduce(
        (total, starts) => total + starts.size,
        0,
      );
      const sampledAt = retained.map((row) => row.sampledAt.getTime());
      const sourceComplete = !truncated;
      const cpuKnown = processes.some((item) => item.cpu.status === "observed");
      const resultStatus = "unknown" as const;
      return {
        ...envelope,
        status: resultStatus,
        facts: [
          `${retained.length} amostras de processo observadas; ${processes.length} instâncias distintas no recorte.`,
          "CPU é delta de CPU acumulada dividido por tempo monotônico entre amostras da mesma instância; pode exceder 100% em processos multithread.",
          "As métricas descrevem somente os processos amostrados, não CPU ou memória do host/container.",
          `Cobertura da janela: ${sourceComplete ? "sem truncamento no limite consultado" : "amostra truncada; tendências podem estar incompletas"}.`,
        ],
        hypotheses: [],
        nextSteps: cpuKnown
          ? [
              "Compare a série com métricas da fila e de banco; esses dados não identificam a causa do consumo.",
            ]
          : [
              "Aguarde pelo menos duas amostras monotônicas da mesma instância antes de avaliar CPU.",
            ],
        data: {
          sampleCount: retained.length,
          sampleLimit: limit,
          truncated,
          actualSamplePeriod: {
            from: new Date(Math.min(...sampledAt)).toISOString(),
            to: new Date(Math.max(...sampledAt)).toISOString(),
          },
          observedProcessStarts,
          restartCount: null,
          restartAssessment: "UNKNOWN_WITHOUT_STABLE_REPLICA_IDENTITY",
          restartCountIsLowerBound: true,
          services: [
            ...new Set(processes.map((item) => item.service).filter((value) => value !== null)),
          ],
          processes,
          cpuMeaning: "PROCESS_CPU_DELTA_OVER_MONOTONIC_ELAPSED",
          thresholds: "NOT_CONFIGURED",
          lagAssessment: "unknown",
        },
      };
    } catch {
      return {
        ...envelope,
        status: "unavailable" as const,
        facts: [],
        hypotheses: [],
        nextSteps: [
          "Verifique a consulta read-only e o timeout do banco; a ferramenta não coleta amostras.",
        ],
        data: { reason: "RESOURCE_TELEMETRY_UNAVAILABLE" as const },
      };
    }
  }
}

import { IResourceTelemetryRepository } from "../interfaces/i-resource-telemetry.repository";
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { ResourceSample, ResourceSampleFilter } from "../interfaces/resource-telemetry.types";

const sampleSelect = {
  id: true,
  sampledAt: true,
  service: true,
  instanceId: true,
  startedAt: true,
  serviceVersion: true,
  cpuUserMicros: true,
  cpuSystemMicros: true,
  elapsedMicros: true,
  rssBytes: true,
  heapUsedBytes: true,
  heapTotalBytes: true,
} as const;

@Injectable()
export class ResourceTelemetryRepository implements IResourceTelemetryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findSamples(filter: ResourceSampleFilter): Promise<ResourceSample[]> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        return tx.operationalResourceSample.findMany({
          where: {
            sampledAt: { gte: filter.from, lt: filter.to },
            ...(filter.service ? { service: filter.service } : {}),
          },
          orderBy: [{ sampledAt: "desc" }, { id: "desc" }],
          take: filter.limit,
          select: sampleSelect,
        });
      },
      { maxWait: 500, timeout: 3000 },
    );
  }

  async writeSampleAndPrune(sample: Omit<ResourceSample, "id">): Promise<void> {
    const cutoff = new Date(sample.sampledAt.getTime() - 8 * 24 * 60 * 60 * 1000);
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
        await tx.operationalResourceSample.create({ data: sample });
        const expired = await tx.operationalResourceSample.findMany({
          where: { sampledAt: { lt: cutoff } },
          orderBy: [{ sampledAt: "asc" }, { id: "asc" }],
          take: 500,
          select: { id: true },
        });
        if (expired.length > 0) {
          await tx.operationalResourceSample.deleteMany({
            where: { id: { in: expired.map((row) => row.id) } },
          });
        }
      },
      { maxWait: 500, timeout: 3000 },
    );
  }
}

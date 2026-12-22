import { TimelineQuery } from "./timeline-trace.types";

export const TIMELINE_TRACE_REPOSITORY = Symbol("TimelineTraceRepository");

export interface ITimelineTraceRepository {
  query(q: TimelineQuery): Promise<{
    sync: {
      id: string;
      queueName: string;
      jobId: string;
      attempt: number;
      status: string;
      phase: string;
      createdAt: Date;
      eventType: string;
    }[];
    jobs: {
      id: string;
      queueName: string;
      jobId: string;
      attempt: number;
      status: string;
      phase: string;
      workerInstanceId: string;
      serviceVersion: string;
      traceId: string;
      startedAt: Date;
      durationMs: number;
    }[];
    failures: {
      id: string;
      queueName: string;
      jobId: string;
      status: string;
      phase: string;
      classification: string;
      attemptCount: number;
      lastSeenAt: Date;
    }[];
  }>;
}

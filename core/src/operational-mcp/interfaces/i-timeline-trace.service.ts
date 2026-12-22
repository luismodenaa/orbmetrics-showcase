export const TIMELINE_TRACE_SERVICE = Symbol("TimelineTraceService");

export interface ITimelineTraceService {
  integrationTimeline(input: unknown, now?: Date): Promise<Record<string, unknown>>;
  jobTrace(input: unknown, now?: Date): Promise<Record<string, unknown>>;
}

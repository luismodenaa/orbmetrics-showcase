export const QUEUE_SCHEDULER_SERVICE = Symbol("QueueSchedulerService");

export interface IQueueSchedulerService {
  queueHealth(input: unknown, now?: Date): Promise<Record<string, unknown>>;
  schedulerHealth(input: unknown, now?: Date): Promise<Record<string, unknown>>;
}

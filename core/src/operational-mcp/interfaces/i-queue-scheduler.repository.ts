import { OperationalPeriod } from "./operational-period.types";

export const QUEUE_SCHEDULER_REPOSITORY = Symbol("QueueSchedulerRepository");

export interface IQueueSchedulerRepository {
  queueExecutions(
    period: OperationalPeriod,
    queueName?: string,
  ): Promise<
    {
      queueName: string;
      status: string;
      errorType: string;
      startedAt: Date;
      finishedAt: Date;
      durationMs: number;
    }[]
  >;
  schedulerExecutions(
    period: OperationalPeriod,
    schedulerName?: string,
  ): Promise<
    {
      status: string;
      startedAt: Date;
      finishedAt: Date;
      durationMs: number;
      schedulerName: string;
      jobsEnqueued: number;
    }[]
  >;
}

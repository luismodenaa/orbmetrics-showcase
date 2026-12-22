import { SYNC_QUEUES } from "@orbmetrics/core";

export function mayRemoveAdminQueueJobs(queueName: string): boolean {
  return queueName !== SYNC_QUEUES.ADMIN_AUDIT;
}

export type TimelineSource = "failure" | "job" | "sync";
export type TimelineCursor = { time: string; source: TimelineSource; id: string };
export type TimelineQuery = {
  from: Date;
  to: Date;
  limit: number;
  accountId?: string;
  queueName?: string;
  jobId?: string;
  cursor?: TimelineCursor;
};

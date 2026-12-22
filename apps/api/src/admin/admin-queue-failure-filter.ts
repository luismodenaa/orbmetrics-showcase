export interface FailedJobErrorSignals {
  failedReason?: string | null;
  stacktrace?: string[];
}

export function isHandledMarketplaceActionFailure(
  job: FailedJobErrorSignals,
): boolean {
  const reason = `${job.failedReason ?? ""} ${job.stacktrace?.join(" ") ?? ""}`.toLowerCase();
  return (
    reason.includes("error_kyc_auth") ||
    reason.includes("complete the seller registration")
  );
}

export function countVisibleFailedJobs(
  totalFailed: number,
  fullyScannedJobs: FailedJobErrorSignals[],
): number {
  const handled = fullyScannedJobs.filter(
    isHandledMarketplaceActionFailure,
  ).length;
  return Math.max(0, totalFailed - handled);
}

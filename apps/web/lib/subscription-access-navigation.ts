export const SUBSCRIPTION_MANAGEMENT_PATH = "/dashboard/subscription";
export const BILLING_RECOVERY_PATHS = [
  SUBSCRIPTION_MANAGEMENT_PATH,
  "/dashboard/settings",
  "/dashboard/mcp",
  "/dashboard/suporte",
] as const;

export function isBillingRecoveryPath(pathname: string): boolean {
  const normalizedPathname =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;

  return BILLING_RECOVERY_PATHS.some(
    (recoveryPath) =>
      normalizedPathname === recoveryPath ||
      normalizedPathname.startsWith(`${recoveryPath}/`),
  );
}

export function shouldRedirectToSubscription(
  responseStatus: number,
  currentPathname: string,
): boolean {
  if (responseStatus !== 402) return false;

  return !isBillingRecoveryPath(currentPathname);
}

export class SubscriptionRedirectCoordinator {
  private redirectInFlight = false;

  settle(currentPathname: string): void {
    if (!shouldRedirectToSubscription(402, currentPathname)) {
      this.redirectInFlight = false;
    }
  }

  claim(responseStatus: number, currentPathname: string): boolean {
    if (
      this.redirectInFlight ||
      !shouldRedirectToSubscription(responseStatus, currentPathname)
    ) {
      return false;
    }

    this.redirectInFlight = true;
    return true;
  }
}

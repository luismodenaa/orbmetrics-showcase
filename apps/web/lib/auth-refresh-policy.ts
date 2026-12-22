export type RefreshFailure = "invalid" | "transient";
export type SessionRefreshRoute = "dashboard" | "auth-entry" | null;

const AUTH_ENTRY_PATHS = new Set(["/login", "/register"]);

export function classifyRefreshFailure(status?: number): RefreshFailure {
  return status === 400 || status === 401 ? "invalid" : "transient";
}

export function classifySessionRefreshRoute(
  pathname: string,
): SessionRefreshRoute {
  if (pathname.startsWith("/dashboard")) return "dashboard";
  if (AUTH_ENTRY_PATHS.has(pathname)) return "auth-entry";
  return null;
}

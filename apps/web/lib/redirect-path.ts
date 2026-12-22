const POST_LOGIN_REDIRECT_PREFIXES = ["/dashboard"] as const;

export function getSafeRelativeRedirectPath(
  next: string | null | undefined,
  fallback = "/login",
): string {
  const candidate = next?.trim();
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//")) {
    return fallback;
  }
  return candidate;
}

export function getSafePostLoginRedirectPath(
  next: string | null | undefined,
  fallback = "/dashboard",
): string {
  const safePath = getSafeRelativeRedirectPath(next, fallback);
  const isAllowed = POST_LOGIN_REDIRECT_PREFIXES.some(
    (prefix) =>
      safePath === prefix ||
      safePath.startsWith(`${prefix}/`) ||
      safePath.startsWith(`${prefix}?`) ||
      safePath.startsWith(`${prefix}#`),
  );

  return isAllowed ? safePath : fallback;
}

export function appendNextToLoginPath(
  loginPath: string,
  returnPath: string | null | undefined,
): string {
  const next = getSafePostLoginRedirectPath(returnPath, "");
  if (!next) return loginPath;

  const url = new URL(loginPath, "https://orbmetrics.local");
  url.searchParams.set("next", next);
  return `${url.pathname}${url.search}${url.hash}`;
}

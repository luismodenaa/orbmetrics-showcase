function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

function isLocalUrl(value: string | undefined): boolean {
  if (!value) return false;

  try {
    return isLocalHostname(new URL(value).hostname);
  } catch {
    return false;
  }
}

/**
 * Detecta runtime local do backend sem depender só de NODE_ENV.
 * Para o core/backend, FRONTEND_URL e ML_REDIRECT_URI refletem melhor
 * quando a stack está rodando em localhost.
 */
export function isLocalRuntimeEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return isLocalUrl(env.FRONTEND_URL) || isLocalUrl(env.ML_REDIRECT_URI);
}

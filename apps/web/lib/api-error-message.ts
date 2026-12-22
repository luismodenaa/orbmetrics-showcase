/**
 * Extrai mensagem legível de respostas de erro da API (Nest / proxy Next).
 */
export function getApiErrorMessage(
  payload: unknown,
  fallback: string,
): string {
  if (!payload || typeof payload !== "object") {
    return fallback;
  }

  const record = payload as { message?: unknown; error?: unknown };

  if (typeof record.message === "string" && record.message.trim()) {
    return record.message.trim();
  }

  if (Array.isArray(record.message)) {
    const parts = record.message.filter(
      (item): item is string => typeof item === "string" && item.trim().length > 0,
    );
    if (parts.length > 0) {
      return parts.join(" ");
    }
  }

  if (typeof record.error === "string" && record.error.trim()) {
    return record.error.trim();
  }

  return fallback;
}

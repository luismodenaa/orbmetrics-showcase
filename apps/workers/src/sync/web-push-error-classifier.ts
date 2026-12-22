export type WebPushSendFailure = {
  errorCode: string;
  statusCode?: number;
  transient: boolean;
};

const TRANSIENT_NETWORK_CODES = new Map<string, string>([
  ["EAI_AGAIN", "eai_again"],
  ["ENOTFOUND", "enotfound"],
  ["ECONNABORTED", "econnaborted"],
  ["ECONNREFUSED", "econnrefused"],
  ["ECONNRESET", "econnreset"],
  ["EHOSTUNREACH", "ehostunreach"],
  ["ENETUNREACH", "enetunreach"],
  ["ETIMEDOUT", "etimedout"],
  ["ERR_SOCKET_CLOSED", "socket_closed"],
  ["ERR_TLS_CERT_ALTNAME_INVALID", "tls_cert_altname_invalid"],
  ["UNABLE_TO_GET_ISSUER_CERT", "tls_issuer_cert"],
  ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "tls_leaf_signature"],
  ["CERT_HAS_EXPIRED", "tls_cert_expired"],
  ["DEPTH_ZERO_SELF_SIGNED_CERT", "tls_self_signed_cert"],
  ["SELF_SIGNED_CERT_IN_CHAIN", "tls_self_signed_chain"],
]);

export function classifyWebPushSendError(
  error: unknown,
): WebPushSendFailure {
  const nodes = collectErrorNodes(error);
  const statusCodes = nodes.flatMap((node) => {
    const statusCode =
      readNumberProperty(node, "statusCode") ??
      readNumberProperty(node, "status");
    return statusCode === undefined ? [] : [statusCode];
  });
  const terminalStatus = [410, 404, 413, 400].find((status) =>
    statusCodes.includes(status),
  );
  if (terminalStatus !== undefined) {
    return {
      errorCode: `provider_${terminalStatus}`,
      statusCode: terminalStatus,
      transient: false,
    };
  }

  const transientStatus = statusCodes.find(
    (status) => status === 429 || status >= 500,
  );
  if (transientStatus !== undefined) {
    return {
      errorCode: `provider_${transientStatus}`,
      statusCode: transientStatus,
      transient: true,
    };
  }

  for (const node of nodes) {
    const runtimeCode = readStringProperty(node, "code")?.toUpperCase();
    const safeCode = runtimeCode
      ? TRANSIENT_NETWORK_CODES.get(runtimeCode)
      : undefined;
    if (safeCode) {
      return {
        errorCode: `provider_network_${safeCode}`,
        transient: true,
      };
    }
  }

  for (const node of nodes) {
    const message = readErrorMessage(node).toLowerCase();
    if (message.includes("vapid") && message.includes("subject")) {
      return { errorCode: "vapid_subject_invalid", transient: false };
    }
    if (message.includes("vapid") && message.includes("public key")) {
      return { errorCode: "vapid_public_key_invalid", transient: false };
    }
    if (message.includes("vapid") && message.includes("private key")) {
      return { errorCode: "vapid_private_key_invalid", transient: false };
    }
    if (message.includes("payload") && message.includes("too large")) {
      return { errorCode: "payload_too_large", transient: false };
    }
  }

  return { errorCode: "provider_client_error", transient: false };
}

function collectErrorNodes(error: unknown): unknown[] {
  const result: unknown[] = [];
  const visited = new Set<object>();
  const pending: Array<{ value: unknown; depth: number }> = [
    { value: error, depth: 0 },
  ];

  while (pending.length > 0 && result.length < 32) {
    const current = pending.shift();
    if (!current) break;
    const { value, depth } = current;
    result.push(value);
    if (!value || typeof value !== "object" || depth >= 8) continue;
    if (visited.has(value)) continue;
    visited.add(value);

    const cause = readUnknownProperty(value, "cause");
    if (cause !== undefined) {
      pending.push({ value: cause, depth: depth + 1 });
    }
    const errors = readUnknownProperty(value, "errors");
    if (Array.isArray(errors)) {
      for (const nested of errors) {
        pending.push({ value: nested, depth: depth + 1 });
      }
    }
  }

  return result;
}

function readNumberProperty(
  value: unknown,
  property: string,
): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = readUnknownProperty(value, property);
  return typeof candidate === "number" ? candidate : undefined;
}

function readStringProperty(
  value: unknown,
  property: string,
): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = readUnknownProperty(value, property);
  return typeof candidate === "string" ? candidate : undefined;
}

function readUnknownProperty(value: object, property: string): unknown {
  try {
    return Reflect.get(value, property);
  } catch {
    return undefined;
  }
}

function readErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

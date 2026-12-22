export const CORS_ORIGIN_DENIED_CODE = "CORS_ORIGIN_DENIED";

export class CorsOriginDeniedError extends Error {
  readonly code = CORS_ORIGIN_DENIED_CODE;

  constructor() {
    super("Origin não permitida por CORS");
    this.name = "CorsOriginDeniedError";
  }
}

export function isCorsOriginDeniedError(
  error: unknown,
): error is CorsOriginDeniedError {
  return (
    error instanceof CorsOriginDeniedError &&
    error.code === CORS_ORIGIN_DENIED_CODE
  );
}

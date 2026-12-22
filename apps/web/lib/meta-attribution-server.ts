import type { NextRequest } from "next/server";
import { META_REGISTRATION_CONTEXT_HEADER, metaClientIpFromForwardedFor, signMetaRegistrationContext, type MetaRegistrationOperation } from "@orbmetrics/core/meta-conversions/meta-registration-context";

/** Headers are created here, never copied from browser-supplied proof/body fields. */
export function metaRegistrationHeaders(request: NextRequest, body: unknown, operation: MetaRegistrationOperation): Record<string, string> {
  if (request.cookies.get("orbmetrics_tracking_marketing")?.value === "0") return {};
  const proof = signMetaRegistrationContext(operation, body, {
    clientIpAddress: metaClientIpFromForwardedFor(request.headers.get("x-forwarded-for")),
    clientUserAgent: request.headers.get("user-agent") ?? undefined,
  });
  return proof ? { [META_REGISTRATION_CONTEXT_HEADER]: proof } : {};
}

/** Browser cookies override body fields; no tokens or provider URLs are forwarded. */
export function metaAttributionFromRequest(request: NextRequest) {
  const subject = request.cookies.get("orbmetrics_cookie_subject")?.value;
  const cookie = (name: string) => {
    const value = request.cookies.get(name)?.value;
    return value && /^fb\.\d+\.\d{13}\.[A-Za-z0-9._-]{1,450}$/.test(value)
      ? value
      : undefined;
  };
  return {
    metaMarketingDisabled: request.cookies.get("orbmetrics_tracking_marketing")?.value === "0",
    metaSubjectId:
      subject && /^[a-zA-Z0-9_-]{16,128}$/.test(subject) ? subject : undefined,
    metaFbp: cookie("_fbp"),
    metaFbc: cookie("_fbc"),
  };
}

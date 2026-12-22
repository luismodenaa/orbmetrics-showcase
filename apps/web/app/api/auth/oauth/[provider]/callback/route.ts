import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import {
  OAUTH_LINK_COOKIE,
  OAUTH_LINK_META_COOKIE,
  OAUTH_NEXT_COOKIE,
  OAUTH_REGISTRATION_COOKIE,
  oauthBindingCookie,
  setUserAuthCookies,
  type AuthMethod,
} from "@/lib/auth-cookies";
import { getSafePostLoginRedirectPath } from "@/lib/redirect-path";
import {
  buildPublicAppUrl,
  describeOAuthCallbackFailure,
} from "@/lib/oauth-callback";

type RouteContext = { params: Promise<{ provider: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  return handleCallback(request, context, "GET");
}

export async function POST(request: NextRequest, context: RouteContext) {
  return handleCallback(request, context, "POST");
}

async function handleCallback(
  request: NextRequest,
  { params }: RouteContext,
  method: "GET" | "POST",
) {
  const { provider: rawProvider } = await params;
  const provider = rawProvider.toLowerCase();
  if (provider !== "google" && provider !== "apple") {
    return redirectError(request, "provider");
  }
  const callback =
    method === "GET"
      ? Object.fromEntries(request.nextUrl.searchParams.entries())
      : await readFormCallback(request);
  if (callback.error || !callback.code || !callback.state) {
    return redirectError(request, callback.error ? "denied" : "invalid");
  }
  const browserBinding = request.cookies.get(oauthBindingCookie(provider))?.value;
  if (!browserBinding) return redirectError(request, "expired");

  try {
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/oauth/${provider}/callback`,
      {
        code: callback.code,
        state: callback.state,
        browserBinding,
        ...(callback.user ? { appleUser: callback.user } : {}),
      },
      { timeout: 12_000 },
    );
    const secure = process.env.NODE_ENV === "production";
    const next = getSafePostLoginRedirectPath(
      request.cookies.get(OAUTH_NEXT_COOKIE)?.value,
    );
    let response: NextResponse;
    if (data.status === "ok") {
      response = NextResponse.redirect(publicAppUrl(request, next), 303);
      setUserAuthCookies(
        response,
        data.auth,
        provider as AuthMethod,
        browserBinding,
      );
      response.cookies.set(OAUTH_NEXT_COOKIE, "", {
        httpOnly: true,
        secure,
        sameSite: "lax",
        maxAge: 0,
        path: "/",
      });
    } else if (data.status === "registration_required") {
      response = NextResponse.redirect(
        publicAppUrl(request, "/register/complete"),
        303,
      );
      response.cookies.set(OAUTH_REGISTRATION_COOKIE, data.registrationToken, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        maxAge: 15 * 60,
        path: "/",
      });
    } else if (data.status === "link_required") {
      response = NextResponse.redirect(
        publicAppUrl(request, "/login/link-account"),
        303,
      );
      response.cookies.set(OAUTH_LINK_COOKIE, data.linkToken, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        maxAge: 15 * 60,
        path: "/",
      });
      response.cookies.set(
        OAUTH_LINK_META_COOKIE,
        Buffer.from(
          JSON.stringify({ provider, maskedEmail: data.maskedEmail }),
          "utf8",
        ).toString("base64url"),
        {
          httpOnly: true,
          secure,
          sameSite: "lax",
          maxAge: 15 * 60,
          path: "/",
        },
      );
    } else {
      return redirectError(request, "invalid");
    }
    response.cookies.set(oauthBindingCookie(provider), "", {
      httpOnly: true,
      secure: provider === "apple" ? true : secure,
      sameSite: provider === "apple" ? "none" : "lax",
      maxAge: 0,
      path: `/api/auth/oauth/${provider}/callback`,
    });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  } catch (error: unknown) {
    console.error("[auth/oauth/callback] callback failed", {
      provider,
      appVersion: process.env.APP_VERSION ?? "unknown",
      ...describeOAuthCallbackFailure(error),
    });
    return redirectError(request, "failed");
  }
}

async function readFormCallback(request: NextRequest): Promise<Record<string, string>> {
  const form = await request.formData();
  const result: Record<string, string> = {};
  for (const key of ["code", "state", "error", "user"]) {
    const value = form.get(key);
    if (typeof value === "string") result[key] = value;
  }
  return result;
}

function redirectError(request: NextRequest, code: string): NextResponse {
  const response = NextResponse.redirect(
    publicAppUrl(request, `/login?oauth_error=${encodeURIComponent(code)}`),
    303,
  );
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

function publicAppUrl(request: NextRequest, path: string): URL {
  return buildPublicAppUrl(path, request.nextUrl.origin);
}

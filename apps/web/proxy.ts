import { NextRequest, NextResponse } from "next/server";
import {
  buildContentSecurityPolicy,
  WEB_CORS_ALLOW_METHODS,
  WEB_CORS_ALLOW_ORIGIN,
} from "./lib/security-headers";
import {
  appendNextToLoginPath,
  getSafePostLoginRedirectPath,
} from "./lib/redirect-path";
import {
  LAST_AUTH_METHOD_COOKIE,
  REFRESH_TOKEN_COOKIE,
  SESSION_BINDING_COOKIE,
  clearUserAuthCookies,
  setUserAuthCookies,
  type AuthMethod,
} from "./lib/auth-cookies";
import {
  classifyRefreshFailure,
  classifySessionRefreshRoute,
} from "./lib/auth-refresh-policy";

const AUTH_ROUTES = [
  "/login",
  "/register",
  "/register/complete",
  "/login/link-account",
];

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const base64 = token.split(".")[1];
    if (!base64) return null;
    const json = Buffer.from(base64, "base64url").toString("utf-8");
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isTokenValid(
  cookie: ReturnType<NextRequest["cookies"]["get"]>,
  purposes: readonly ("user_access" | "admin_access" | "support_access")[],
): boolean {
  if (!cookie) return false;
  const payload = decodeJwtPayload(cookie.value);
  if (!payload) return false;
  const exp = payload.exp as number | undefined;
  if (
    !exp ||
    !purposes.includes(
      payload.purpose as "user_access" | "admin_access" | "support_access",
    )
  ) {
    return false;
  }
  return Date.now() / 1000 < exp;
}

function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function applyCsp(response: NextResponse, nonce: string) {
  response.headers.set("Content-Security-Policy", buildContentSecurityPolicy(nonce));
  response.headers.set("Access-Control-Allow-Origin", WEB_CORS_ALLOW_ORIGIN);
  response.headers.set("Access-Control-Allow-Methods", WEB_CORS_ALLOW_METHODS);
  response.headers.set("Vary", "Origin");
  return response;
}

function applyNoIndexRedirect(response: NextResponse, nonce: string) {
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return applyCsp(response, nonce);
}

function authTemporarilyUnavailable(nonce: string, status = 503): NextResponse {
  const response = NextResponse.json(
    { error: "Não foi possível renovar a sessão. Tente novamente." },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": "3",
        "X-Robots-Tag": "noindex, nofollow",
      },
    },
  );
  return applyCsp(response, nonce);
}

export async function proxy(request: NextRequest) {
  const nonce = createNonce();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  const { pathname, search } = request.nextUrl;
  requestHeaders.set("x-pathname", pathname);

  if (request.method === "OPTIONS") {
    return applyCsp(new NextResponse(null, { status: 204 }), nonce);
  }

  const rawToken = request.cookies.get("orbmetrics_token");
  const token = isTokenValid(rawToken, ["user_access", "support_access"])
    ? rawToken
    : undefined;
  const adminToken = request.cookies.get("orbmetrics_admin_token");
  const isAuthRoute = AUTH_ROUTES.some((r) => pathname === r);
  const refreshRoute = classifySessionRefreshRoute(pathname);
  const isDashboard = refreshRoute === "dashboard";
  const isAdmin = pathname.startsWith("/admin");
  const isAdminLogin = pathname === "/admin/login";

  if (!token && refreshRoute) {
    const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;
    const sessionBinding = request.cookies.get(SESSION_BINDING_COOKIE)?.value;
    if (refreshToken) {
      if (!sessionBinding) {
        const invalid = NextResponse.redirect(
          refreshRoute === "dashboard"
            ? new URL(
                appendNextToLoginPath("/login", `${pathname}${search}`),
                request.url,
              )
            : request.nextUrl,
          303,
        );
        clearUserAuthCookies(invalid);
        return applyNoIndexRedirect(invalid, nonce);
      }
      try {
        const backendResponse = await fetch(
          `${process.env.BACKEND_URL}/auth/session/refresh`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken, sessionBinding }),
            cache: "no-store",
            signal: AbortSignal.timeout(8_000),
          },
        );
        if (backendResponse.ok) {
          const auth = await backendResponse.json();
          const method = request.cookies.get(LAST_AUTH_METHOD_COOKIE)?.value;
          const authMethod: AuthMethod =
            method === "google" || method === "apple" ? method : "email";
          const destination =
            refreshRoute === "dashboard"
              ? request.nextUrl
              : new URL(
                  getSafePostLoginRedirectPath(
                    request.nextUrl.searchParams.get("next"),
                  ),
                  request.url,
                );
          const refreshed = NextResponse.redirect(destination, 303);
          setUserAuthCookies(refreshed, auth, authMethod, sessionBinding);
          return applyCsp(refreshed, nonce);
        }
        if (classifyRefreshFailure(backendResponse.status) === "transient") {
          if (refreshRoute === "dashboard") {
            return authTemporarilyUnavailable(
              nonce,
              backendResponse.status === 429 ? 429 : 503,
            );
          }
        } else {
          const expired = NextResponse.redirect(
            refreshRoute === "dashboard"
              ? new URL(
                  appendNextToLoginPath("/login", `${pathname}${search}`),
                  request.url,
                )
              : request.nextUrl,
            303,
          );
          clearUserAuthCookies(expired);
          return applyNoIndexRedirect(expired, nonce);
        }
      } catch {
        if (refreshRoute === "dashboard") {
          return authTemporarilyUnavailable(nonce);
        }
      }
    }
  }

  // Admin route protection
  if (isAdmin && !isAdminLogin) {
    if (!adminToken || !isTokenValid(adminToken, ["admin_access"])) {
      return applyNoIndexRedirect(
        NextResponse.redirect(new URL("/admin/login", request.url)),
        nonce,
      );
    }
    const payload = decodeJwtPayload(adminToken.value);
    if (payload?.role !== "ADMIN") {
      return applyNoIndexRedirect(
        NextResponse.redirect(new URL("/admin/login", request.url)),
        nonce,
      );
    }
  }


  // Access válido ou renovado impede iniciar outro login/cadastro por engano.
  if (token && isAuthRoute) {
    const next = getSafePostLoginRedirectPath(
      request.nextUrl.searchParams.get("next"),
    );
    return applyCsp(NextResponse.redirect(new URL(next, request.url)), nonce);
  }

  // Redireciona usuário não autenticado que tenta acessar o dashboard
  if (!token && isDashboard) {
    const loginPath = appendNextToLoginPath("/login", `${pathname}${search}`);
    return applyNoIndexRedirect(
      NextResponse.redirect(new URL(loginPath, request.url)),
      nonce,
    );
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  return applyCsp(response, nonce);
}

export const config = {
  matcher: [
    // Prefetch tambem precisa de x-pathname: o layout usa a rota para liberar
    // assinatura/suporte durante o bloqueio de billing e evitar auto-redirect.
    "/dashboard/:path*",
    {
      source:
        "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};

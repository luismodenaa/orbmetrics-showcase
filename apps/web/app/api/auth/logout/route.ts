import { NextRequest, NextResponse } from "next/server";
import {
  getSafeRelativeRedirectPath,
  hasAllowedMutationOrigin,
} from "@/lib/auth-route-security";
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  clearUserAuthCookies,
} from "@/lib/auth-cookies";

const INSTALLATION_COOKIE = "orbmetrics_pwa_installation";

// POST /api/auth/logout — chamado pelo botão de sair
export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const token = request.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;

  const installationId = request.cookies.get(INSTALLATION_COOKIE)?.value;
  if (installationId && token) {
    try {
      await fetch(`${process.env.BACKEND_URL}/web-push/subscription`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ installationId }),
        signal: AbortSignal.timeout(1_500),
      });
    } catch {
      // Logout não depende da disponibilidade do backend de push.
    }
  }

  if (refreshToken) {
    await fetch(`${process.env.BACKEND_URL}/auth/session/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      signal: AbortSignal.timeout(2_000),
    }).catch(() => undefined);
  }

  const response = NextResponse.json({ success: true });
  clearUserAuthCookies(response);
  response.cookies.set(INSTALLATION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
  return response;
}

// GET sem efeitos colaterais: apenas redireciona para uma rota interna segura.
export async function GET(request: NextRequest) {
  const safePath = getSafeRelativeRedirectPath(
    request.nextUrl.searchParams.get("next"),
    "/login",
  );
  return NextResponse.redirect(new URL(safePath, request.url), 303);
}

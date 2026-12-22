import { NextRequest, NextResponse } from "next/server";
import {
  hasAllowedMutationOrigin,
  requireVerifiedAdminJwt,
} from "@/lib/auth-route-security";
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  SESSION_BINDING_COOKIE,
} from "@/lib/auth-cookies";
import { buildPublicAppUrl } from "@/lib/oauth-callback";

type SupportAccessResponse = {
  accessToken: string;
  accessTokenMaxAgeSeconds: number;
};

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireVerifiedAdminJwt(request);
  if ("response" in auth) {
    return auth.response;
  }

  const { id } = await params;
  const backendResponse = await fetch(
    `${process.env.BACKEND_URL}/admin/users/${encodeURIComponent(id)}/support-access`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${auth.token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    },
  ).catch(() => null);

  if (!backendResponse) {
    return NextResponse.json(
      { error: "Não foi possível iniciar o acesso de suporte" },
      { status: 503 },
    );
  }
  if (!backendResponse.ok) {
    const error = await backendResponse.json().catch(() => ({
      error: "Não foi possível iniciar o acesso de suporte",
    }));
    return NextResponse.json(error, { status: backendResponse.status });
  }

  const result = (await backendResponse.json()) as Partial<SupportAccessResponse>;
  if (
    typeof result.accessToken !== "string" ||
    typeof result.accessTokenMaxAgeSeconds !== "number" ||
    result.accessTokenMaxAgeSeconds <= 0
  ) {
    return NextResponse.json(
      { error: "Resposta inválida ao iniciar o acesso de suporte" },
      { status: 502 },
    );
  }

  const secure = process.env.NODE_ENV === "production";
  const response = NextResponse.redirect(
    buildPublicAppUrl("/dashboard", request.nextUrl.origin),
    303,
  );
  for (const cookieName of [REFRESH_TOKEN_COOKIE, SESSION_BINDING_COOKIE]) {
    response.cookies.set(cookieName, "", {
      httpOnly: true,
      secure,
      sameSite: "strict",
      maxAge: 0,
      path: "/",
    });
  }
  response.cookies.set(ACCESS_TOKEN_COOKIE, result.accessToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    maxAge: result.accessTokenMaxAgeSeconds,
    path: "/",
  });
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

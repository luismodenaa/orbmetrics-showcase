import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { randomBytes } from "node:crypto";
import {
  OAUTH_LINK_COOKIE,
  OAUTH_LINK_META_COOKIE,
  OAUTH_NEXT_COOKIE,
  OAUTH_REGISTRATION_COOKIE,
  setUserAuthCookies,
  type AuthMethod,
} from "@/lib/auth-cookies";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";
import { getSafePostLoginRedirectPath } from "@/lib/redirect-path";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  const linkToken = request.cookies.get(OAUTH_LINK_COOKIE)?.value;
  const metaRaw = request.cookies.get(OAUTH_LINK_META_COOKIE)?.value;
  if (!linkToken || !metaRaw) {
    return NextResponse.json({ error: "Vínculo expirado" }, { status: 401 });
  }
  try {
    const { code } = (await request.json()) as { code?: unknown };
    const meta = JSON.parse(Buffer.from(metaRaw, "base64url").toString("utf8")) as {
      provider?: string;
    };
    const sessionBinding = randomBytes(32).toString("base64url");
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/oauth/link/verify`,
      { linkToken, code, sessionBinding },
      { timeout: 10_000 },
    );
    const response = NextResponse.json({
      user: data.user,
      next: getSafePostLoginRedirectPath(
        request.cookies.get(OAUTH_NEXT_COOKIE)?.value,
      ),
    });
    const method: AuthMethod =
      meta.provider === "apple" ? "apple" : "google";
    setUserAuthCookies(response, data, method, sessionBinding);
    for (const name of [
      OAUTH_LINK_COOKIE,
      OAUTH_LINK_META_COOKIE,
      OAUTH_REGISTRATION_COOKIE,
      OAUTH_NEXT_COOKIE,
    ]) {
      response.cookies.set(name, "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 0,
        path: "/",
      });
    }
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, { status: error.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

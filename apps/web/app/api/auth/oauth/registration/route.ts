import { metaAttributionFromRequest, metaRegistrationHeaders } from "@/lib/meta-attribution-server";
import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { randomBytes } from "node:crypto";
import {
  OAUTH_NEXT_COOKIE,
  OAUTH_REGISTRATION_COOKIE,
  setUserAuthCookies,
  type AuthMethod,
} from "@/lib/auth-cookies";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";
import { getSafePostLoginRedirectPath } from "@/lib/redirect-path";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(OAUTH_REGISTRATION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: "Cadastro expirado" }, { status: 401 });
  try {
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/oauth/registration/pending`,
      { registrationToken: token },
      { timeout: 8_000 },
    );
    return NextResponse.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Cadastro expirado" }, { status: 401 });
  }
}

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  const token = request.cookies.get(OAUTH_REGISTRATION_COOKIE)?.value;
  if (!token) return NextResponse.json({ error: "Cadastro expirado" }, { status: 401 });
  try {
    const body = await request.json();
    const pending = await axios.post(
      `${process.env.BACKEND_URL}/auth/oauth/registration/pending`,
      { registrationToken: token },
      { timeout: 8_000 },
    );
    const sessionBinding = randomBytes(32).toString("base64url");
    const registrationBody = { ...body, ...metaAttributionFromRequest(request), registrationToken: token, sessionBinding };
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/oauth/registration/complete`,
      registrationBody,
      { timeout: 12_000, headers: metaRegistrationHeaders(request, registrationBody, "oauth-registration") },
    );
    const response = NextResponse.json({
      user: data.user,
      next: getSafePostLoginRedirectPath(
        request.cookies.get(OAUTH_NEXT_COOKIE)?.value,
      ),
    });
    setUserAuthCookies(
      response,
      data,
      String(pending.data.provider).toLowerCase() as AuthMethod,
      sessionBinding,
    );
    response.cookies.set(OAUTH_REGISTRATION_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    response.cookies.set(OAUTH_NEXT_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, { status: error.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

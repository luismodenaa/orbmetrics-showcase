import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import {
  LAST_AUTH_METHOD_COOKIE,
  REFRESH_TOKEN_COOKIE,
  SESSION_BINDING_COOKIE,
  setUserAuthCookies,
  type AuthMethod,
} from "@/lib/auth-cookies";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";
import { classifyRefreshFailure } from "@/lib/auth-refresh-policy";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  const refreshToken = request.cookies.get(REFRESH_TOKEN_COOKIE)?.value;
  const sessionBinding = request.cookies.get(SESSION_BINDING_COOKIE)?.value;
  if (!refreshToken || !sessionBinding) {
    return NextResponse.json({ error: "Sessão ausente" }, { status: 401 });
  }
  try {
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/session/refresh`,
      { refreshToken, sessionBinding },
      { timeout: 8_000 },
    );
    const method = request.cookies.get(LAST_AUTH_METHOD_COOKIE)?.value;
    const authMethod: AuthMethod =
      method === "google" || method === "apple" ? method : "email";
    const response = NextResponse.json({ ok: true });
    setUserAuthCookies(response, data, authMethod, sessionBinding);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      if (classifyRefreshFailure(error.response.status) === "invalid") {
        return NextResponse.json({ error: "Sessão expirada" }, { status: 401 });
      }
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json(
      { error: "Serviço de autenticação temporariamente indisponível" },
      { status: 503, headers: { "Retry-After": "3" } },
    );
  }
}

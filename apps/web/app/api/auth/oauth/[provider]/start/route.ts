import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";
import { getSafePostLoginRedirectPath } from "@/lib/redirect-path";
import {
  OAUTH_NEXT_COOKIE,
  oauthBindingCookie,
} from "@/lib/auth-cookies";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> },
) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  const { provider: rawProvider } = await params;
  const provider = rawProvider.toLowerCase();
  if (provider !== "google" && provider !== "apple") {
    return NextResponse.json({ error: "Provedor inválido" }, { status: 404 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { next, ...oauthInput } = body;
    const browserBinding = randomBytes(32).toString("base64url");
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/oauth/${provider}/start`,
      { ...oauthInput, browserBinding },
      { timeout: 8_000 },
    );
    const response = NextResponse.json({ authorizationUrl: data.authorizationUrl });
    const secure = process.env.NODE_ENV === "production";
    response.cookies.set(oauthBindingCookie(provider), browserBinding, {
      httpOnly: true,
      secure: provider === "apple" ? true : secure,
      sameSite: provider === "apple" ? "none" : "lax",
      maxAge: 10 * 60,
      path: `/api/auth/oauth/${provider}/callback`,
    });
    response.cookies.set(
      OAUTH_NEXT_COOKIE,
      getSafePostLoginRedirectPath(
        typeof next === "string" ? next : null,
      ),
      {
        httpOnly: true,
        secure: provider === "apple" ? true : secure,
        sameSite: provider === "apple" ? "none" : "lax",
        maxAge: 20 * 60,
        path: "/",
      },
    );
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json({ error: "Método de acesso indisponível" }, { status: 503 });
  }
}

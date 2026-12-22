import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import {
  OAUTH_LINK_COOKIE,
  OAUTH_LINK_META_COOKIE,
  OAUTH_REGISTRATION_COOKIE,
} from "@/lib/auth-cookies";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  const registrationToken = request.cookies.get(OAUTH_REGISTRATION_COOKIE)?.value;
  if (!registrationToken) {
    return NextResponse.json({ error: "Cadastro expirado" }, { status: 401 });
  }
  try {
    const { email } = (await request.json()) as { email?: unknown };
    const pending = await axios.post(
      `${process.env.BACKEND_URL}/auth/oauth/registration/pending`,
      { registrationToken },
      { timeout: 8_000 },
    );
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/oauth/link/start`,
      { registrationToken, email },
      { timeout: 8_000 },
    );
    const response = NextResponse.json({ ok: true });
    const cookieOptions = {
      httpOnly: true as const,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
      maxAge: 15 * 60,
      path: "/",
    };
    response.cookies.set(OAUTH_LINK_COOKIE, data.linkToken, cookieOptions);
    response.cookies.set(
      OAUTH_LINK_META_COOKIE,
      Buffer.from(
        JSON.stringify({
          provider: String(pending.data.provider).toLowerCase(),
          maskedEmail: data.maskedEmail,
        }),
        "utf8",
      ).toString("base64url"),
      cookieOptions,
    );
    return response;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, { status: error.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";

function setCookieOnResponse(
  response: NextResponse,
  token: string,
  maxAge: number,
) {
  response.cookies.set("orbmetrics_admin_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge,
    path: "/",
  });
}

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ message: "Origem inválida" }, { status: 403 });
  }
  try {
    const body = await request.json();

    // Step 2: verify login challenge code
    if (body.challengeCode && body.attemptToken) {
      const { data } = await axios.post(
        `${process.env.BACKEND_URL}/auth/admin/verify`,
        { attemptToken: body.attemptToken, code: body.challengeCode },
        { timeout: 8_000 },
      );

      if (data.user?.role !== "ADMIN") {
        return NextResponse.json({ message: "Acesso negado" }, { status: 403 });
      }

      const response = NextResponse.json({ status: "ok", user: data.user });
      setCookieOnResponse(
        response,
        data.accessToken,
        data.accessTokenMaxAgeSeconds,
      );
      return response;
    }

    // Step 1: initial login
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/auth/admin/login`,
      { email: body.email, password: body.password },
      { timeout: 8_000 },
    );

    if (data.status === "challenge_required") {
      if (data.challengeType === "EMAIL_VERIFICATION") {
        return NextResponse.json(
          { message: "E-mail não verificado. Verifique sua caixa de entrada." },
          { status: 403 },
        );
      }
      // LOGIN_CHALLENGE: forward challenge to frontend
      return NextResponse.json({
        status: "challenge_required",
        attemptToken: data.attemptToken,
      });
    }

    if (data.user?.role !== "ADMIN") {
      return NextResponse.json({ message: "Acesso negado" }, { status: 403 });
    }

    const response = NextResponse.json({ status: "ok", user: data.user });
    setCookieOnResponse(
      response,
      data.accessToken,
      data.accessTokenMaxAgeSeconds,
    );
    return response;
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      const status = err.response.status;
      if (status === 429) {
        return NextResponse.json(
          { message: "Muitas tentativas. Aguarde antes de tentar novamente." },
          { status: 429 },
        );
      }
    }
    return NextResponse.json({ message: "Credenciais inválidas" }, { status: 401 });
  }
}

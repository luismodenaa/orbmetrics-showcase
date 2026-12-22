import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";

const INVITE_COOKIE = "orbmetrics_team_invite";

// POST /api/team/invite/validate → POST /team/invite/validate { token }
// Public — no auth cookie needed.
// Token passed in request body (never in URL) for security.
export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ message: "Origem inválida" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Corpo inválido" }, { status: 400 });
  }

  const bodyToken = (body as Record<string, unknown>)?.token;
  const token =
    (typeof bodyToken === "string" ? bodyToken : undefined) ??
    request.cookies.get(INVITE_COOKIE)?.value;
  if (typeof token !== "string" || !token) {
    return NextResponse.json({ message: "Token obrigatório" }, { status: 400 });
  }

  try {
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/team/invite/validate`,
      { token },
    );
    const response = NextResponse.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
    response.cookies.set(INVITE_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 48 * 60 * 60,
      path: "/api/team/invite",
    });
    return response;
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      const errData = err.response.data;
      return NextResponse.json(
        typeof errData === "object" && errData !== null
          ? errData
          : { message: "Convite inválido" },
        { status: err.response.status },
      );
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

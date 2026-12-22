import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { randomBytes } from "node:crypto";
import { fetchAuthenticatedUser } from "@/lib/server-auth-user";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";
import { setUserAuthCookies } from "@/lib/auth-cookies";

const INVITE_COOKIE = "orbmetrics_team_invite";

// POST /api/team/invite/accept → POST /team/invite/accept
// Public — creates user, sets httpOnly cookie
export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  try {
    const body = await request.json();
    const token = request.cookies.get(INVITE_COOKIE)?.value;
    if (!token) {
      return NextResponse.json({ error: "Convite expirado" }, { status: 401 });
    }

    const sessionBinding = randomBytes(32).toString("base64url");
    const { data } = await axios.post(
      `${process.env.BACKEND_URL}/team/invite/accept`,
      { ...body, token, sessionBinding },
    );

    const user = await fetchAuthenticatedUser(data.accessToken);
    const response = NextResponse.json({ user });
    setUserAuthCookies(response, data, "email", sessionBinding);
    response.cookies.set(INVITE_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 0,
      path: "/api/team/invite",
    });
    response.headers.set("Cache-Control", "no-store");

    return response;
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, {
        status: err.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

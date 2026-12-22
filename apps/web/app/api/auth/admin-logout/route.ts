import { NextRequest, NextResponse } from "next/server";
import { clearCookie, hasAllowedMutationOrigin } from "@/lib/auth-route-security";

const ADMIN_TOKEN_COOKIE = "orbmetrics_admin_token";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  if (!request.cookies.get(ADMIN_TOKEN_COOKIE)?.value) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  clearCookie(response, ADMIN_TOKEN_COOKIE, { httpOnly: true });
  return response;
}

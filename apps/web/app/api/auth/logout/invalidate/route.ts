import { NextRequest, NextResponse } from "next/server";
import { clearUserAuthCookies } from "@/lib/auth-cookies";

/** Limpa sessão inválida e redireciona ao login (uso server-side, ex.: token revogado). */
export async function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/login", request.url), 303);
  clearUserAuthCookies(response);
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

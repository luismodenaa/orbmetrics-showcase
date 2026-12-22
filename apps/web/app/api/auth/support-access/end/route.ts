import { NextRequest, NextResponse } from "next/server";
import { clearUserAuthCookies } from "@/lib/auth-cookies";
import { hasAllowedMutationOrigin } from "@/lib/auth-route-security";
import { buildPublicAppUrl } from "@/lib/oauth-callback";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const response = NextResponse.redirect(
    buildPublicAppUrl("/admin/users", request.nextUrl.origin),
    303,
  );
  clearUserAuthCookies(response);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

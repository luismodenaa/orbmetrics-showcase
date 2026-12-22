import { NextRequest, NextResponse } from "next/server";
import {
  hasAllowedMutationOrigin,
  requireAuthCookie,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const body = await request.json();
  const res = await fetch(
    `${process.env.BACKEND_URL}/users/me/email/current/confirm`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${auth.token}`,
      },
      body: JSON.stringify(body),
      cache: "no-store",
    },
  );

  const text = await res.text();
  return new NextResponse(text || "{}", {
    status: res.status,
    headers: {
      "Content-Type":
        res.headers.get("content-type") ?? "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

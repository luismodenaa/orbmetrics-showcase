import { NextRequest, NextResponse } from "next/server";
import {
  hasAllowedMutationOrigin,
  requireVerifiedJwt,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const { id } = await params;

  try {
    const contentType = request.headers.get("content-type") ?? "";
    const body = await request.arrayBuffer();

    const res = await fetch(`${process.env.BACKEND_URL}/support/tickets/${id}/attachments`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${auth.token}`,
        "Content-Type": contentType,
      },
      body,
    });

    const data = await res.json();
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

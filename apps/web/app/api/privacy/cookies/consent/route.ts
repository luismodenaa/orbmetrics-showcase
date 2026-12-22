import { NextRequest, NextResponse } from "next/server";
import { hasAllowedMutationOrigin, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

function backendHeaders(request: NextRequest): HeadersInit {
  const headers: Record<string, string> = {};
  const token = request.cookies.get(USER_TOKEN_COOKIE)?.value?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function GET(request: NextRequest) {
  const backendUrl = process.env.BACKEND_URL?.trim();
  if (!backendUrl) {
    return NextResponse.json({ error: "BACKEND_URL não configurado" }, { status: 500 });
  }

  const subjectId = request.nextUrl.searchParams.get("subjectId")?.trim();
  if (!subjectId || subjectId.length < 16) {
    return NextResponse.json({ error: "subjectId inválido" }, { status: 400 });
  }

  try {
    const qs = new URLSearchParams({ subjectId });
    const res = await fetch(`${backendUrl}/privacy/cookies/consent?${qs}`, {
      method: "GET",
      headers: backendHeaders(request),
      cache: "no-store",
    });
    const text = await res.text();
    return new NextResponse(text || "{}", {
      status: res.status,
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("proxy GET /api/privacy/cookies/consent", err);
    return NextResponse.json(
      { error: process.env.NODE_ENV === "production" ? "Erro interno" : message },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const backendUrl = process.env.BACKEND_URL?.trim();
  if (!backendUrl) {
    return NextResponse.json({ error: "BACKEND_URL não configurado" }, { status: 500 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  try {
    const res = await fetch(`${backendUrl}/privacy/cookies/consent`, {
      method: "PUT",
      headers: {
        ...backendHeaders(request),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const text = await res.text();
    return new NextResponse(text || "{}", {
      status: res.status,
      headers: {
        "Content-Type": res.headers.get("content-type") ?? "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("proxy PUT /api/privacy/cookies/consent", err);
    return NextResponse.json(
      { error: process.env.NODE_ENV === "production" ? "Erro interno" : message },
      { status: 500 },
    );
  }
}

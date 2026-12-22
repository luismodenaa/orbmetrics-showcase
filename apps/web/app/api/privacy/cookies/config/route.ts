import { NextResponse } from "next/server";

export async function GET() {
  const backendUrl = process.env.BACKEND_URL?.trim();
  if (!backendUrl) {
    return NextResponse.json({ error: "BACKEND_URL não configurado" }, { status: 500 });
  }

  try {
    const res = await fetch(`${backendUrl}/privacy/cookies/config`, {
      method: "GET",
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
    console.error("proxy GET /api/privacy/cookies/config", err);
    return NextResponse.json(
      { error: process.env.NODE_ENV === "production" ? "Erro interno" : message },
      { status: 500 },
    );
  }
}

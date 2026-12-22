import { NextResponse } from "next/server";

export async function GET() {
  try {
    const response = await fetch(
      `${process.env.BACKEND_URL}/auth/oauth/providers`,
      { cache: "no-store", signal: AbortSignal.timeout(5_000) },
    );
    const data = await response.json();
    return NextResponse.json(data, {
      status: response.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { google: false, apple: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}

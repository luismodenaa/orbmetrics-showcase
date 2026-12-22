import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_LINK_META_COOKIE,
} from "@/lib/auth-cookies";

export async function GET(request: NextRequest) {
  const raw = request.cookies.get(OAUTH_LINK_META_COOKIE)?.value;
  if (!raw) return NextResponse.json({ error: "Vínculo expirado" }, { status: 401 });
  try {
    const data = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Vínculo inválido" }, { status: 401 });
  }
}

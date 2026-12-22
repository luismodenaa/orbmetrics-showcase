import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { hasAllowedMutationOrigin, requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

const NO_STORE = { "Cache-Control": "no-store" };

function authResponse(request: NextRequest) {
  return requireAuthCookie(request, USER_TOKEN_COOKIE);
}

export async function GET(request: NextRequest) {
  const auth = authResponse(request);
  if ("response" in auth) return auth.response;
  const scope = request.nextUrl.searchParams.get("scope") === "team" ? "team" : "mine";
  try {
    const { data } = await axios.get(`${process.env.BACKEND_URL}/mcp-connections?scope=${scope}`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data, { headers: NO_STORE });
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status, headers: NO_STORE });
    }
    return NextResponse.json({ message: "Erro interno" }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ message: "Origem não permitida" }, { status: 403 });
  }
  const auth = authResponse(request);
  if ("response" in auth) return auth.response;
  try {
    const body = await request.json();
    const { data } = await axios.post(`${process.env.BACKEND_URL}/mcp-connections`, body, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data, { status: 201, headers: NO_STORE });
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status, headers: NO_STORE });
    }
    return NextResponse.json({ message: "Erro interno" }, { status: 500, headers: NO_STORE });
  }
}

import axios from "axios";
import { NextRequest, NextResponse } from "next/server";
import {
  hasAllowedMutationOrigin,
  requireVerifiedJwt,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

type RouteContext = { params: Promise<{ path: string[] }> };

async function handler(
  request: NextRequest,
  context: RouteContext,
  method: "GET" | "POST",
) {
  if (method === "POST" && !hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  const { path } = await context.params;
  const isAllowedGet =
    method === "GET" && path.length === 1 && path[0] === "next";
  const isAllowedInteraction =
    method === "POST" &&
    path.length === 2 &&
    path[1] === "interactions" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(path[0] ?? "");
  if (!isAllowedGet && !isAllowedInteraction) {
    return NextResponse.json({ error: "Rota inválida" }, { status: 404 });
  }
  const backendPath = path.map(encodeURIComponent).join("/");

  try {
    const response = await axios({
      method,
      url: `${process.env.BACKEND_URL}/in-app-announcements/${backendPath}`,
      headers: { Authorization: `Bearer ${auth.token}` },
      data: method === "POST" ? await request.json() : undefined,
    });
    return NextResponse.json(response.data, { status: response.status });
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export function GET(request: NextRequest, context: RouteContext) {
  return handler(request, context, "GET");
}

export function POST(request: NextRequest, context: RouteContext) {
  return handler(request, context, "POST");
}

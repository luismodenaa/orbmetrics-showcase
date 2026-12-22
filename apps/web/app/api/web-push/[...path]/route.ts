import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import {
  hasAllowedMutationOrigin,
  requireVerifiedJwt,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

const WEB_PUSH_INSTALLATION_COOKIE = "orbmetrics_pwa_installation";

async function handler(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  method: "GET" | "POST" | "DELETE",
) {
  if (method !== "GET" && !hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const { path } = await context.params;
  const backendUrl = new URL(
    `${process.env.BACKEND_URL}/web-push/${path.join("/")}`,
  );
  request.nextUrl.searchParams.forEach((value, key) => {
    backendUrl.searchParams.append(key, value);
  });
  const body =
    method === "GET" ? undefined : await request.json().catch(() => undefined);

  try {
    const upstream = await axios({
      method,
      url: backendUrl.toString(),
      headers: { Authorization: `Bearer ${auth.token}` },
      data: body,
    });
    const response = NextResponse.json(upstream.data, {
      status: upstream.status,
    });
    if (
      method === "POST" &&
      ["installation", "subscription"].includes(path.join("/")) &&
      typeof body?.installationId === "string"
    ) {
      response.cookies.set(
        WEB_PUSH_INSTALLATION_COOKIE,
        body.installationId,
        {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          maxAge: 365 * 24 * 60 * 60,
          path: "/",
        },
      );
    }
    return response;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

type RouteContext = { params: Promise<{ path: string[] }> };

export function GET(request: NextRequest, context: RouteContext) {
  return handler(request, context, "GET");
}

export function POST(request: NextRequest, context: RouteContext) {
  return handler(request, context, "POST");
}

export function DELETE(request: NextRequest, context: RouteContext) {
  return handler(request, context, "DELETE");
}

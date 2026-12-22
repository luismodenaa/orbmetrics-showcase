import { NextRequest, NextResponse } from "next/server";
import axios, { AxiosError, AxiosRequestConfig } from "axios";
import {
  hasAllowedMutationOrigin,
  requireVerifiedAdminJwt,
} from "@/lib/auth-route-security";

async function handler(request: NextRequest, method: string) {
  if (method !== "GET" && !hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireVerifiedAdminJwt(request);
  if ("response" in auth) {
    return auth.response;
  }

  const segments = request.nextUrl.pathname.replace("/api/admin/", "");
  const backendUrl = new URL(`${process.env.BACKEND_URL}/admin/${segments}`);
  request.nextUrl.searchParams.forEach((value, key) => {
    backendUrl.searchParams.append(key, value);
  });

  try {
    const config: AxiosRequestConfig = {
      method,
      url: backendUrl.toString(),
      headers: { Authorization: `Bearer ${auth.token}` },
    };
    if (method !== "GET") {
      config.data = await request.json().catch(() => undefined);
    }
    const { data } = await axios(config);
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (err instanceof AxiosError && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  return handler(request, "GET");
}

export async function POST(request: NextRequest) {
  return handler(request, "POST");
}

export async function PATCH(request: NextRequest) {
  return handler(request, "PATCH");
}

export async function DELETE(request: NextRequest) {
  return handler(request, "DELETE");
}

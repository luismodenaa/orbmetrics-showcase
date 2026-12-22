import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import {
  hasAllowedMutationOrigin,
  requireVerifiedJwt,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  try {
    const { data } = await axios.get(`${process.env.BACKEND_URL}/support/tickets`, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response)
      return NextResponse.json(err.response.data, { status: err.response.status });
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  try {
    const body = await request.json();
    const { data } = await axios.post(`${process.env.BACKEND_URL}/support/tickets`, body, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response)
      return NextResponse.json(err.response.data, { status: err.response.status });
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

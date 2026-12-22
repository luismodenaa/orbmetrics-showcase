import axios from "axios";
import { NextRequest, NextResponse } from "next/server";
import {
  requireAuthCookie,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;

  const params = request.nextUrl.searchParams.toString();
  const url = `${process.env.BACKEND_URL}/shipping-cost-monitoring/events${
    params ? `?${params}` : ""
  }`;

  try {
    const { data } = await axios.get(url, {
      headers: { Authorization: `Bearer ${auth.token}` },
    });
    return NextResponse.json(data);
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json(
      { error: "Não foi possível carregar o monitoramento de frete" },
      { status: 500 },
    );
  }
}

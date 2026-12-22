import axios from "axios";
import { NextRequest, NextResponse } from "next/server";
import {
  requireVerifiedJwt,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth.response;
  if (auth.payload.purpose === "support_access") {
    return NextResponse.json(
      { error: "Modo suporte não pode consultar conexões Shopee Ads" },
      { status: 403 },
    );
  }

  try {
    const { data } = await axios.get(
      `${process.env.BACKEND_URL}/auth/SHOPEE/ads/connections`,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    return NextResponse.json(data);
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response) {
      return NextResponse.json(error.response.data, {
        status: error.response.status,
      });
    }
    return NextResponse.json(
      { error: "Não foi possível consultar as conexões Shopee Ads" },
      { status: 500 },
    );
  }
}

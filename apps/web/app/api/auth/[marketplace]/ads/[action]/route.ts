import axios from "axios";
import { NextRequest, NextResponse } from "next/server";
import {
  requireVerifiedJwt,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";

function rejectSupport(request: NextRequest) {
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) return auth;
  if (auth.payload.purpose === "support_access") {
    return {
      response: NextResponse.json(
        { error: "Modo suporte não pode gerenciar conexões de Ads" },
        { status: 403 },
      ),
    };
  }
  return auth;
}

function proxyError(error: unknown) {
  if (axios.isAxiosError(error) && error.response) {
    return NextResponse.json(error.response.data, {
      status: error.response.status,
    });
  }
  return NextResponse.json(
    { error: "Não foi possível acessar a conexão de Ads" },
    { status: 500 },
  );
}

export async function GET(
  request: NextRequest,
  {
    params,
  }: { params: Promise<{ marketplace: string; action: string }> },
) {
  const auth = rejectSupport(request);
  if ("response" in auth) return auth.response;
  const { marketplace, action } = await params;
  if (!new Set(["url", "status"]).has(action)) {
    return NextResponse.json({ error: "Ação inválida" }, { status: 404 });
  }
  const marketplaceAccountId = request.nextUrl.searchParams.get(
    "marketplaceAccountId",
  );
  if (!marketplaceAccountId) {
    return NextResponse.json(
      { error: "marketplaceAccountId é obrigatório" },
      { status: 400 },
    );
  }

  try {
    const { data } = await axios.get(
      `${process.env.BACKEND_URL}/auth/${marketplace}/ads/${action}`,
      {
        params: { marketplaceAccountId },
        headers: { Authorization: `Bearer ${auth.token}` },
      },
    );
    return NextResponse.json(data);
  } catch (error: unknown) {
    return proxyError(error);
  }
}

export async function POST(
  request: NextRequest,
  {
    params,
  }: { params: Promise<{ marketplace: string; action: string }> },
) {
  const auth = rejectSupport(request);
  if ("response" in auth) return auth.response;
  const { marketplace, action } = await params;
  if (action !== "disconnect") {
    return NextResponse.json({ error: "Ação inválida" }, { status: 404 });
  }
  const payload = (await request.json().catch(() => null)) as {
    marketplaceAccountId?: string;
  } | null;
  if (!payload?.marketplaceAccountId) {
    return NextResponse.json(
      { error: "marketplaceAccountId é obrigatório" },
      { status: 400 },
    );
  }

  try {
    await axios.post(
      `${process.env.BACKEND_URL}/auth/${marketplace}/ads/disconnect`,
      payload,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    return new NextResponse(null, { status: 204 });
  } catch (error: unknown) {
    return proxyError(error);
  }
}

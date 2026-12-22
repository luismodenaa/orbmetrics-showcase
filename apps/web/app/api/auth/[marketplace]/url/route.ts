import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireVerifiedJwt, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ marketplace: string }> },
) {
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }
  if (auth.payload.purpose === "support_access") {
    return NextResponse.json(
      { error: "Modo suporte não pode conectar marketplaces" },
      { status: 403 },
    );
  }

  const { marketplace } = await params;
  const companyId = request.nextUrl.searchParams.get("companyId");
  const query = companyId ? `?companyId=${encodeURIComponent(companyId)}` : "";

  try {
    const { data } = await axios.get(
      `${process.env.BACKEND_URL}/auth/${marketplace}/url${query}`,
      { headers: { Authorization: `Bearer ${auth.token}` } },
    );
    return NextResponse.json(data);
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, {
        status: err.response.status,
      });
    }
    return NextResponse.json(
      { error: "Erro ao obter URL de autorização" },
      { status: 500 },
    );
  }
}

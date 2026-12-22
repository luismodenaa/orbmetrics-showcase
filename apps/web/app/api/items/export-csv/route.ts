import { NextRequest, NextResponse } from "next/server";
import axios from "axios";
import { requireAuthCookie, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const params = request.nextUrl.searchParams.toString();
  const url = `${process.env.BACKEND_URL}/items/export-csv${params ? `?${params}` : ""}`;

  try {
    const { data } = await axios.get<string>(url, {
      headers: { Authorization: `Bearer ${auth.token}` },
      responseType: "text",
    });
    return new NextResponse(data, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=produtos.csv",
      },
    });
  } catch (err: unknown) {
    if (axios.isAxiosError(err) && err.response) {
      return NextResponse.json(err.response.data, { status: err.response.status });
    }
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

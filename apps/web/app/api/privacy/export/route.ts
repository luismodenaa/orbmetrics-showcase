import { NextRequest, NextResponse } from "next/server";
import { requireVerifiedJwt, USER_TOKEN_COOKIE } from "@/lib/auth-route-security";

export async function GET(request: NextRequest) {
  const auth = requireVerifiedJwt(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }
  if (auth.payload.purpose === "support_access") {
    return NextResponse.json(
      { error: "Modo suporte não pode exportar dados pessoais" },
      { status: 403 },
    );
  }

  const backendResponse = await fetch(`${process.env.BACKEND_URL}/privacy/export`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${auth.token}`,
    },
  });

  if (!backendResponse.ok) {
    const body = await backendResponse.text();
    let payload: unknown = { error: "Erro ao exportar dados" };

    if (body) {
      try {
        payload = JSON.parse(body);
      } catch {
        payload = { error: body };
      }
    }

    return NextResponse.json(payload, { status: backendResponse.status });
  }

  const body = await backendResponse.arrayBuffer();
  const response = new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": backendResponse.headers.get("content-type") ?? "application/zip",
      "Content-Disposition":
        backendResponse.headers.get("content-disposition") ??
        'attachment; filename="orbmetrics-data-export.zip"',
    },
  });

  const receiptCode = backendResponse.headers.get("x-privacy-receipt-code");
  if (receiptCode) {
    response.headers.set("X-Privacy-Receipt-Code", receiptCode);
  }

  return response;
}

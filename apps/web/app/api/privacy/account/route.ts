import { NextRequest, NextResponse } from "next/server";
import {
  hasAllowedMutationOrigin,
  requireAuthCookie,
  USER_TOKEN_COOKIE,
} from "@/lib/auth-route-security";
import { clearUserAuthCookies } from "@/lib/auth-cookies";

const DEVICE_COOKIE = "orbmetrics_device";

export async function POST(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  try {
    const backendResponse = await fetch(
      `${process.env.BACKEND_URL}/privacy/account/confirmation`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}` },
        cache: "no-store",
      },
    );
    const responseText = await backendResponse.text();
    return new NextResponse(responseText || "{}", {
      status: backendResponse.status,
      headers: {
        "Content-Type":
          backendResponse.headers.get("content-type") ??
          "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    console.error("Falha no proxy de confirmação de exclusão", err);
    return NextResponse.json({ error: "Erro interno" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!hasAllowedMutationOrigin(request)) {
    return NextResponse.json({ error: "Origem inválida" }, { status: 403 });
  }

  const auth = requireAuthCookie(request, USER_TOKEN_COOKIE);
  if ("response" in auth) {
    return auth.response;
  }

  const body = await readJsonBody(request);
  try {
    const backendResponse = await fetch(
      `${process.env.BACKEND_URL}/privacy/account`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${auth.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        cache: "no-store",
      },
    );
    const responseText = await backendResponse.text();

    if (!backendResponse.ok) {
      return new NextResponse(responseText || fallbackErrorBody(backendResponse.status), {
        status: backendResponse.status,
        headers: {
          "Content-Type":
            backendResponse.headers.get("content-type") ??
            "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    const response = new NextResponse(responseText || "{}", {
      status: 200,
      headers: {
        "Content-Type":
          backendResponse.headers.get("content-type") ??
          "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
    clearUserAuthCookies(response);
    response.cookies.set(DEVICE_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Falha no proxy /api/privacy/account", err);

    return NextResponse.json(
      {
        error:
          process.env.NODE_ENV === "production"
            ? "Erro interno"
            : `Falha no proxy /api/privacy/account: ${message}`,
      },
      { status: 500 },
    );
  }
}

async function readJsonBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function fallbackErrorBody(status: number): string {
  return JSON.stringify({
    message:
      status === 401 || status === 422
        ? "Código inválido ou expirado"
        : "Erro ao excluir conta",
    statusCode: status,
  });
}

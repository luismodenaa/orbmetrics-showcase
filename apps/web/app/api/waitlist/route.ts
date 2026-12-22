import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const email = (body?.email ?? "").toString().trim().toLowerCase();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ message: "E-mail inválido." }, { status: 400 });
    }

    const res = await fetch(`${process.env.BACKEND_URL}/waitlist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      return NextResponse.json(
        { message: (data as { message?: string })?.message ?? "Erro ao cadastrar." },
        { status: res.status },
      );
    }

    return NextResponse.json({ message: "E-mail cadastrado com sucesso." }, { status: 201 });
  } catch {
    return NextResponse.json({ message: "Erro interno." }, { status: 500 });
  }
}

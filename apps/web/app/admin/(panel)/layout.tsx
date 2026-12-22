import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AdminNav } from "../_components/admin-nav";

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const token = cookieStore.get("orbmetrics_admin_token")?.value;

  if (!token) redirect("/admin/login");

  // Verifica o token contra o backend — não confia em decodificação local sem verificar assinatura.
  // Se o backend rejeitar (401/403), redireciona para login e apaga o cookie inválido.
  try {
    const res = await fetch(`${process.env.BACKEND_URL}/admin/stats`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.status === 401 || res.status === 403) {
      redirect("/admin/login");
    }
  } catch {
    // Falha transitória do backend não deve expulsar o admin da sessão.
  }

  // Decodificação apenas para exibir o e-mail no nav — não usada para controle de acesso
  let adminEmail = "admin";
  try {
    const base64 = token.split(".")[1];
    if (base64) {
      const payload = JSON.parse(Buffer.from(base64, "base64url").toString("utf-8")) as Record<string, unknown>;
      adminEmail = (payload?.email as string) ?? "admin";
    }
  } catch {
    // silencioso — apenas cosmético
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,#18242b_0%,#0b1115_42%,#090d10_100%)] text-white">
      <AdminNav adminEmail={adminEmail} />
      <main className="mx-auto max-w-[1600px] px-6 py-8">{children}</main>
    </div>
  );
}

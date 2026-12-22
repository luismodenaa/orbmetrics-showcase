import type { Metadata } from "next";
import { Navbar } from "../(marketing)/_components/navbar";
import { Footer } from "../(marketing)/_components/footer";

export const metadata: Metadata = { title: "Política de privacidade" };

export default function PortfolioInformationPage() {
  return (
    <>
      <Navbar />
      <main className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-3xl font-semibold tracking-tight">Política de privacidade</h1>
        <p className="mt-4 text-muted-foreground">O site original foi descontinuado. Para explorar esta cópia localmente, use dados fictícios e deixe desabilitadas as integrações externas.</p>
        <section aria-labelledby="cookies-heading" id="cookies" className="mt-10 space-y-3">
          <h2 className="text-xl font-semibold" id="cookies-heading">Cookies e análise de uso</h2>
          <p>O recurso de replay inclui a área autenticada quando a análise está habilitada.</p>
          <p>Os campos de formulário são mascarados durante o replay.</p>
          <p>É possível alterar a escolha em Definir cookies, no rodapé.</p>
        </section>
      </main>
      <Footer />
    </>
  );
}

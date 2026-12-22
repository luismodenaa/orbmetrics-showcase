import type { Metadata } from "next";
import { Navbar } from "../(marketing)/_components/navbar";
import { Footer } from "../(marketing)/_components/footer";

export const metadata: Metadata = { title: "Termos de uso" };

export default function PortfolioInformationPage() {
  return (
    <>
      <Navbar />
      <main className="mx-auto max-w-3xl px-6 py-16">
        <h1 className="text-3xl font-semibold tracking-tight">Termos de uso</h1>
        <p className="mt-4 text-muted-foreground">Esta edição apresenta o código de um projeto descontinuado. Os direitos sobre o material publicado estão descritos na licença do repositório.</p>
      </main>
      <Footer />
    </>
  );
}

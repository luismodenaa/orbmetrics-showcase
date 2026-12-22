import type { Metadata } from "next";
import Link from "next/link";
import { Navbar } from "./(marketing)/_components/navbar";
import { Footer } from "./(marketing)/_components/footer";

const primaryButtonClass =
  "inline-flex h-9 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80";
const outlineButtonClass =
  "inline-flex h-9 items-center justify-center rounded-lg border border-border bg-background px-4 text-sm font-medium transition-colors hover:bg-muted hover:text-foreground";

export const metadata: Metadata = {
  title: "Página não encontrada",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className="max-w-lg text-center">
          <p className="text-sm font-semibold tracking-[0.2em] text-muted-foreground uppercase">
            Erro 404
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Página não encontrada
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            O endereço pode estar incorreto ou a página foi removida. Volte ao
            início ou explore as páginas públicas do OrbMetrics.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link href="/" className={primaryButtonClass}>
              Voltar ao início
            </Link>
            <Link href="/pricing" className={outlineButtonClass}>
              Ver planos
            </Link>
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            <Link href="/por-que-usar" className="underline-offset-4 hover:underline">
              Por que usar a OrbMetrics?
            </Link>
            {" · "}
            <Link href="/login" className="underline-offset-4 hover:underline">
              Entrar na conta
            </Link>
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}

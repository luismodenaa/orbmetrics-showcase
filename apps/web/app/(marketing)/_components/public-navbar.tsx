import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { LandingCtaLink } from "./landing-cta-link";

export function PublicNavbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.07] bg-[#050506]/90 backdrop-blur-xl">
      <nav className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8" aria-label="Navegação principal">
        <Link href="/" className="flex min-h-11 shrink-0 items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4 focus-visible:ring-offset-background">
          <Image src="/orbmetrics-themedark.png" alt="OrbMetrics" width={430} height={100} style={{ height: "22px", width: "auto" }} priority />
        </Link>

        <div className="hidden items-center gap-7 md:flex">
          <Link href="/#produto" className="inline-flex min-h-11 items-center text-sm text-white/58 transition-colors hover:text-white focus-visible:outline-none focus-visible:text-white">Produto</Link>
          <Link href="/#margem" className="inline-flex min-h-11 items-center text-sm text-white/58 transition-colors hover:text-white focus-visible:outline-none focus-visible:text-white">Margem</Link>
          <Link href="/pricing" className="inline-flex min-h-11 items-center text-sm text-white/58 transition-colors hover:text-white focus-visible:outline-none focus-visible:text-white">Planos</Link>
          <Link href="/guias" className="inline-flex min-h-11 items-center text-sm text-white/58 transition-colors hover:text-white focus-visible:outline-none focus-visible:text-white">Guias</Link>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <Link href="/login" className="hidden min-h-11 items-center px-2 text-sm font-medium text-white/62 transition-colors hover:text-white focus-visible:outline-none focus-visible:text-white sm:inline-flex">Entrar</Link>
          <LandingCtaLink href="/register" cta="free_trial" location="navigation" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-[#08080a] transition-colors hover:bg-white/88 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background">
            Criar conta
            <ArrowUpRight className="size-4" aria-hidden />
          </LandingCtaLink>
        </div>
      </nav>
    </header>
  );
}

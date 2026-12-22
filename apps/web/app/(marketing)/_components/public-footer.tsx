import Image from "next/image";
import Link from "next/link";
import { Instagram } from "lucide-react";
import { FooterCookiePreferencesLink } from "@/components/cookie-consent/footer-cookie-preferences-link";

const INSTAGRAM_URL = "https://www.instagram.com/orbmetrics/";
const LINK_CLASS = "inline-flex min-h-11 items-center text-sm text-white/42 transition-colors hover:text-white focus-visible:outline-none focus-visible:text-white";

export function PublicFooter() {
  return (
    <footer className="border-t border-white/[0.07] bg-[#030304]">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
        <div className="grid gap-12 border-b border-white/[0.07] pb-12 sm:grid-cols-2 lg:grid-cols-[1.5fr_0.8fr_0.8fr_1fr] lg:gap-10">
          <div className="max-w-sm">
            <Link href="/" className="inline-flex min-h-11 items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
              <Image src="/orbmetrics-themedark.png" alt="OrbMetrics" width={430} height={100} className="h-6 w-auto" />
            </Link>
            <p className="mt-5 text-sm leading-6 text-white/42">Dashboard para sellers que precisam enxergar lucro, margem, vendas, produtos e publicidade no mesmo contexto.</p>
            <p className="mt-4 text-xs leading-5 text-white/26">OrbMetrics Tecnologia e Soluções</p>
          </div>

          <div>
            <h3 className="text-sm font-medium text-white/78">Produto</h3>
            <nav className="mt-5 flex flex-col gap-3" aria-label="Links do produto">
              <Link href="/#produto" className={LINK_CLASS}>Dashboard</Link>
              <Link href="/#margem" className={LINK_CLASS}>Margem real</Link>
              <Link href="/pricing" className={LINK_CLASS}>Planos</Link>
              <Link href="/register" className={LINK_CLASS}>Criar conta</Link>
              <Link href="/login" className={LINK_CLASS}>Entrar</Link>
            </nav>
          </div>

          <div>
            <h3 className="text-sm font-medium text-white/78">Conteúdo</h3>
            <nav className="mt-5 flex flex-col gap-3" aria-label="Conteúdo e ajuda">
              <Link href="/guias" className={LINK_CLASS}>Guias</Link>
              <Link href="/por-que-usar" className={LINK_CLASS}>Por que usar</Link>
              <Link href="/#faq" className={LINK_CLASS}>Dúvidas frequentes</Link>
              <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>Instagram</a>
            </nav>
          </div>

          <div>
            <h3 className="text-sm font-medium text-white/78">Integrações ativas</h3>
            <div className="mt-5 flex items-center gap-5">
              <Image src="/marketplaces/mercadolivre-logo.png" alt="Mercado Livre" width={118} height={34} className="h-7 w-auto object-contain opacity-70 grayscale" />
              <Image src="/marketplaces/shoppe-logo.png" alt="Shopee" width={80} height={34} className="h-7 w-auto object-contain opacity-70 grayscale" />
            </div>
            <p className="mt-5 text-xs leading-5 text-white/30">Amazon, Shein e TikTok Shop permanecem no roadmap.</p>
          </div>
        </div>

        <div className="flex flex-col gap-6 pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-white/30">© {new Date().getFullYear()} OrbMetrics. Todos os direitos reservados.</p>
          <nav className="flex flex-wrap items-center gap-x-5 gap-y-3" aria-label="Links legais">
            <Link href="/termos-de-uso" className={LINK_CLASS}>Termos</Link>
            <Link href="/politica-de-privacidade" className={LINK_CLASS}>Privacidade</Link>
            <FooterCookiePreferencesLink className={LINK_CLASS} />
            <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="inline-flex size-10 items-center justify-center rounded-lg border border-white/[0.08] text-white/40 transition-colors hover:border-white/18 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400" aria-label="Instagram da OrbMetrics, abre em nova aba">
              <Instagram className="size-4" aria-hidden />
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}

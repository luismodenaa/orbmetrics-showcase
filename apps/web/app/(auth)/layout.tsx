import type { Metadata } from "next";
import { PublicNavbar } from "../(marketing)/_components/public-navbar";
import Link from "next/link";
import { FooterCookiePreferencesLink } from "@/components/cookie-consent/footer-cookie-preferences-link";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  title: {
    default: "Conta — OrbMetrics",
    template: "%s — OrbMetrics",
  },
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="orb-public dark flex min-h-svh flex-col overflow-x-clip bg-background text-foreground">
      <PublicNavbar />
      <div className="flex min-h-0 flex-1">{children}</div>
      <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-border px-4 py-4 text-xs text-muted-foreground">
        <Link href="/politica-de-privacidade" className="hover:text-foreground">Privacidade</Link>
        <FooterCookiePreferencesLink />
      </footer>
    </div>
  );
}

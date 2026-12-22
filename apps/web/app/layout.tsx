import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { headers } from "next/headers";
import "sonner/dist/styles.css";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { CookieConsentProvider } from "@/components/cookie-consent/cookie-consent-provider";
import { SonnerToaster } from "@/components/sonner-toaster";
import { AffiliateAttributionCapture } from "@/components/billing/affiliate-attribution-capture";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  display: "swap",
});

const SITE_URL = "https://orbmetrics.example";
const APP_NAME = "OrbMetrics";
const APP_DESCRIPTION =
  "Centralize vendas, lucro e anúncios de todos os seus marketplaces em uma dashboard unificada.";

const googleSiteVerification = process.env.GOOGLE_SITE_VERIFICATION;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: APP_NAME,
  title: "OrbMetrics — Dashboard para vendedores de marketplace",
  description: APP_DESCRIPTION,
  ...(googleSiteVerification
    ? { verification: { google: googleSiteVerification } }
    : {}),
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/icone-orbmetrics.svg", type: "image/svg+xml" },
    ],
    shortcut: "/icons/icon-192.png",
    apple: [
      {
        url: "/icons/orb-black-apple-touch-180.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    title: APP_NAME,
    statusBarStyle: "default",
  },
  formatDetection: {
    telephone: false,
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F2F2F5" },
    { media: "(prefers-color-scheme: dark)", color: "#050506" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await headers();

  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body className={`${archivo.variable} antialiased`}>
        <ThemeProvider>
          <CookieConsentProvider>
            <AffiliateAttributionCapture />
            {children}
            <SonnerToaster />
          </CookieConsentProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

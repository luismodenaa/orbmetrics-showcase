import type { NextConfig } from "next";
import path from "path";
import { config as loadEnv } from "dotenv";
import { getStaticSecurityHeaders } from "./lib/security-headers";

loadEnv({ path: path.join(__dirname, "../../.env"), override: false });

const isProd = process.env.NODE_ENV === "production";
const securityHeaders = getStaticSecurityHeaders(isProd);

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: ["framer-motion"],
  turbopack: {
    root: path.join(__dirname, "../.."),
  },
  experimental: {
    // Mantem o cache persistente entre sessoes do dev server.
    turbopackFileSystemCacheForDev: true,
  },
  async headers() {
    return [
      {
        source: "/push-service-worker.js",
        headers: [
          ...securityHeaders,
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/api/auth/:path*",
        headers: [
          { key: "Cache-Control", value: "no-store, max-age=0" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "http2.mlstatic.com",
      },
      {
        protocol: "http",
        hostname: "http2.mlstatic.com",
      },
      {
        protocol: "https",
        hostname: "cf.shopee.com.br",
      },
    ],
  },
  allowedDevOrigins: ["*.trycloudflare.com"],
};

export default nextConfig;

const STATIC_SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-XSS-Protection", value: "1; mode=block" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

export const WEB_CORS_ALLOW_ORIGIN = "https://orbmetrics.example";
export const WEB_CORS_ALLOW_METHODS = "GET, HEAD, OPTIONS";

export function getStaticSecurityHeaders(isProd: boolean) {
  return [
    ...STATIC_SECURITY_HEADERS,
    ...(isProd
      ? [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ]
      : []),
  ];
}

/**
 * Hash legado da home — mantido como fallback.
 * JSON-LD dinâmico (guias, pricing) usa nonce via `JsonLd` + header `x-nonce` do proxy.
 */
const LANDING_JSON_LD_SCRIPT_HASH =
  "'sha256-8XFLJ7hL3pRvGO5E8r5caT1h9o1ARGZDYYvMzX3uPOI='";

const META_PIXEL_SCRIPT_SRC = "https://connect.facebook.net";
const META_PIXEL_EVENT_SRC = "https://www.facebook.com";

const GOOGLE_TAG_MANAGER_SCRIPT_SRC = "https://www.googletagmanager.com";
const GOOGLE_ANALYTICS_CONNECT_SRC = [
  "https://www.google-analytics.com",
  "https://analytics.google.com",
  "https://region1.google-analytics.com",
] as const;

const POSTHOG_SCRIPT_SRC = "https://us-assets.i.posthog.com";
const POSTHOG_CONNECT_SRC = "https://us.i.posthog.com";
const POSTHOG_UI_CONNECT_SRC = "https://us.posthog.com";

function normalizePosthogEnvHost(name: string): string | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  return raw.replace(/\/+$/, "");
}

function posthogCspSources(): {
  scriptSrc: string[];
  connectSrc: string[];
  imgSrc: string[];
} {
  const webHost = normalizePosthogEnvHost("POSTHOG_WEB_HOST");
  const uiHost =
    normalizePosthogEnvHost("POSTHOG_UI_HOST") ?? POSTHOG_UI_CONNECT_SRC;

  const scriptSrc = new Set<string>([POSTHOG_SCRIPT_SRC]);
  const connectSrc = new Set<string>([
    POSTHOG_CONNECT_SRC,
    POSTHOG_SCRIPT_SRC,
    uiHost,
  ]);
  const imgSrc = new Set<string>([POSTHOG_CONNECT_SRC, POSTHOG_SCRIPT_SRC]);

  if (webHost) {
    scriptSrc.add(webHost);
    connectSrc.add(webHost);
    imgSrc.add(webHost);
  }

  return {
    scriptSrc: Array.from(scriptSrc),
    connectSrc: Array.from(connectSrc),
    imgSrc: Array.from(imgSrc),
  };
}

const TRUSTED_IMAGE_ORIGINS = [
  "https://http2.mlstatic.com",
  "https://cf.shopee.com.br",
  "https://c1819fc632cfc789dc2cf297deb9647a.r2.cloudflarestorage.com",
] as const;

const DEV_IMAGE_ORIGINS = ["http://http2.mlstatic.com"] as const;

const TRUSTED_MEDIA_ORIGINS = ["https://media.orbmetrics.example"] as const;

function buildImgSrcDirective(): string {
  const { imgSrc: posthogImgSrc } = posthogCspSources();
  const imageSources = [
    "'self'",
    ...TRUSTED_IMAGE_ORIGINS,
    META_PIXEL_EVENT_SRC,
    GOOGLE_TAG_MANAGER_SCRIPT_SRC,
    ...posthogImgSrc,
    "https://www.google-analytics.com",
    ...(process.env.NODE_ENV === "development" ? DEV_IMAGE_ORIGINS : []),
  ];

  return `img-src ${imageSources.join(" ")}`;
}

export function buildContentSecurityPolicy(nonce: string): string {
  const scriptSrcDev =
    process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  const { scriptSrc: posthogScriptSrc, connectSrc: posthogConnectSrc } =
    posthogCspSources();

  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' ${LANDING_JSON_LD_SCRIPT_HASH} ${META_PIXEL_SCRIPT_SRC} ${GOOGLE_TAG_MANAGER_SCRIPT_SRC} ${posthogScriptSrc.join(" ")}${scriptSrcDev}`,
    `style-src 'self' 'nonce-${nonce}' ${posthogScriptSrc.join(" ")}`,
    "style-src-attr 'unsafe-inline'",
    buildImgSrcDirective(),
    `font-src 'self' ${posthogScriptSrc.join(" ")}`,
    `connect-src 'self' ${META_PIXEL_SCRIPT_SRC} ${META_PIXEL_EVENT_SRC} ${GOOGLE_TAG_MANAGER_SCRIPT_SRC} ${GOOGLE_ANALYTICS_CONNECT_SRC.join(" ")} ${posthogConnectSrc.join(" ")}`,
    `media-src 'self' ${TRUSTED_MEDIA_ORIGINS.join(" ")}`,
    `frame-src 'self' ${GOOGLE_TAG_MANAGER_SCRIPT_SRC}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

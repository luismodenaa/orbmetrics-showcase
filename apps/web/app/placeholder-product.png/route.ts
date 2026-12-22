const PLACEHOLDER_PRODUCT_SVG = `<svg width="72" height="72" viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Produto sem imagem">
  <rect width="72" height="72" rx="10" fill="#F1F5F9"/>
  <path d="M21 27.5L36 19L51 27.5V44.5L36 53L21 44.5V27.5Z" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2" stroke-linejoin="round"/>
  <path d="M21.75 28L36 36L50.25 28" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M36 36V52" stroke="#CBD5E1" stroke-width="2" stroke-linecap="round"/>
  <path d="M28.5 23.75L43.25 32.25" stroke="#E2E8F0" stroke-width="2" stroke-linecap="round"/>
</svg>`;

export const dynamic = "force-static";

export function GET() {
  return new Response(PLACEHOLDER_PRODUCT_SVG, {
    headers: {
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Type": "image/svg+xml",
    },
  });
}

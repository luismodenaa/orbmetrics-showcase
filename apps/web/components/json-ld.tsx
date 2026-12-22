import { headers } from "next/headers";

type JsonLdProps = {
  data: object | string;
};

/** JSON-LD com nonce do middleware — compatível com CSP em produção. */
export async function JsonLd({ data }: JsonLdProps) {
  const nonce = (await headers()).get("x-nonce") ?? "";
  const content = typeof data === "string" ? data : JSON.stringify(data);

  return (
    <script
      type="application/ld+json"
      nonce={nonce || undefined}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: content }}
    />
  );
}

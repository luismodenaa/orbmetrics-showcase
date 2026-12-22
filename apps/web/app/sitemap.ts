import type { MetadataRoute } from "next";
import { GUIDES } from "./(marketing)/_lib/guides-content";

const SITE_URL = "https://orbmetrics.example";

/** Atualize ao publicar mudanças relevantes nas páginas de marketing. */
const SITEMAP_LAST_MODIFIED = new Date("2026-06-10");

const PUBLIC_PAGES: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}> = [
  { path: "", changeFrequency: "weekly", priority: 1 },
  { path: "/pricing", changeFrequency: "monthly", priority: 0.8 },
  { path: "/guias", changeFrequency: "weekly", priority: 0.75 },
  { path: "/por-que-usar", changeFrequency: "monthly", priority: 0.7 },
  ...GUIDES.map((guide) => ({
    path: `/guias/${guide.slug}`,
    changeFrequency: "monthly" as const,
    priority: 0.7,
  })),
  { path: "/politica-de-privacidade", changeFrequency: "yearly", priority: 0.4 },
  { path: "/termos-de-uso", changeFrequency: "yearly", priority: 0.4 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map(({ path, changeFrequency, priority }) => ({
    url: `${SITE_URL}${path}`,
    lastModified: SITEMAP_LAST_MODIFIED,
    changeFrequency,
    priority,
  }));
}

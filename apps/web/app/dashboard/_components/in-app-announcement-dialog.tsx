"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, Megaphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  InAppAnnouncement,
  InAppAnnouncementInteraction,
} from "@/lib/types/in-app-announcement";

export function InAppAnnouncementDialog() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const digestOpen = searchParams.has("salesDigestReport");
  const [announcement, setAnnouncement] = useState<InAppAnnouncement | null>(null);
  const displayedRef = useRef<string | null>(null);

  const record = useCallback(
    (interaction: InAppAnnouncementInteraction) => {
      if (!announcement) return;
      void fetch(`/api/in-app-announcements/${announcement.id}/interactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interaction }),
        keepalive: true,
      });
    },
    [announcement],
  );

  useEffect(() => {
    if (digestOpen) return;
    const controller = new AbortController();
    fetch("/api/in-app-announcements/next", { signal: controller.signal })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((data: InAppAnnouncement | null) => setAnnouncement(data))
      .catch(() => undefined);
    return () => controller.abort();
  }, [digestOpen]);

  useEffect(() => {
    if (!announcement || displayedRef.current === announcement.id) return;
    displayedRef.current = announcement.id;
    record("displayed");
  }, [announcement, record]);

  useEffect(() => {
    if (!announcement) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        record("dismissed");
        setAnnouncement(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [announcement, record]);

  if (!announcement || digestOpen) return null;

  function dismiss() {
    record("dismissed");
    setAnnouncement(null);
  }

  function openAction(
    url: string | null,
    interaction: "primary_clicked" | "secondary_clicked",
  ) {
    if (!url) return;
    record(interaction);
    setAnnouncement(null);
    if (url.startsWith("/") && !url.startsWith("//")) {
      router.push(url);
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="fixed inset-0 z-[115] flex items-center justify-center p-4">
      <button type="button" aria-label="Fechar comunicado" className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={dismiss} />
      <article role="dialog" aria-modal="true" aria-labelledby="in-app-announcement-title" className="relative z-10 max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-card shadow-2xl">
        {announcement.imageUrl ? (
          // URL é validada e sanitizada no backend antes da publicação.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={announcement.imageUrl} alt="" className="max-h-64 w-full object-cover" />
        ) : null}
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Megaphone className="size-5" aria-hidden />
              </span>
              <div>
                {announcement.eyebrow ? (
                  <p className="text-xs font-semibold uppercase tracking-wide text-primary">{announcement.eyebrow}</p>
                ) : null}
                <h2 id="in-app-announcement-title" className="mt-0.5 text-xl font-bold text-foreground">{announcement.title}</h2>
              </div>
            </div>
            <Button type="button" variant="ghost" size="icon" onClick={dismiss} autoFocus>
              <X className="size-4" aria-hidden />
              <span className="sr-only">Fechar</span>
            </Button>
          </div>

          <div
            className="mt-5 space-y-3 text-sm leading-relaxed text-muted-foreground [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-primary [&_blockquote]:pl-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground [&_h3]:font-semibold [&_h3]:text-foreground [&_li]:ml-5 [&_ol]:list-decimal [&_p]:leading-relaxed [&_strong]:text-foreground [&_ul]:list-disc"
            dangerouslySetInnerHTML={{ __html: announcement.bodyHtml }}
          />

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {announcement.secondaryButtonLabel ? (
              <Button type="button" variant="outline" onClick={() => openAction(announcement.secondaryButtonUrl, "secondary_clicked")}>
                {announcement.secondaryButtonLabel}
              </Button>
            ) : null}
            {announcement.primaryButtonLabel ? (
              <Button type="button" onClick={() => openAction(announcement.primaryButtonUrl, "primary_clicked")}>
                {announcement.primaryButtonLabel}
                {announcement.primaryButtonUrl?.startsWith("http") ? <ArrowUpRight className="size-4" aria-hidden /> : null}
              </Button>
            ) : (
              <Button type="button" onClick={dismiss}>Entendi</Button>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}

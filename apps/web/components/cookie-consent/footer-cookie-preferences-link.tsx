"use client";

import { cn } from "@/lib/utils";
import { OPEN_COOKIE_PREFERENCES_EVENT } from "./cookie-consent-context";

export function FooterCookiePreferencesLink({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={cn(
        "text-left transition-colors hover:text-foreground",
        className,
      )}
      onClick={() => {
        window.dispatchEvent(new CustomEvent(OPEN_COOKIE_PREFERENCES_EVENT));
      }}
    >
      Definir cookies
    </button>
  );
}

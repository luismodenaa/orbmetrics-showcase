"use client";

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";

type LandingCtaLinkProps = Omit<ComponentProps<typeof Link>, "children"> & {
  children: ReactNode;
  cta: string;
  location: string;
};

export function LandingCtaLink({
  children,
  cta,
  location,
  onClick,
  ...props
}: LandingCtaLinkProps) {
  return (
    <Link
      {...props}
      onClick={(event) => {
        capturePosthogEvent(POSTHOG_WEB_EVENTS.landingCtaClicked, {
          cta,
          location,
        });
        onClick?.(event);
      }}
    >
      {children}
    </Link>
  );
}

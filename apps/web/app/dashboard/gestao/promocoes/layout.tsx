"use client";

import { MarketplaceFeatureBoundary } from "../../_components/marketplace-feature-boundary";

export default function PromotionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <MarketplaceFeatureBoundary feature="promotions">
      {children}
    </MarketplaceFeatureBoundary>
  );
}

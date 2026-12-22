"use client";

import { MarketplaceFeatureBoundary } from "../_components/marketplace-feature-boundary";

export default function AdsLayout({ children }: { children: React.ReactNode }) {
  return (
    <MarketplaceFeatureBoundary feature="productAds">
      {children}
    </MarketplaceFeatureBoundary>
  );
}

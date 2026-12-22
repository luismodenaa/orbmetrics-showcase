"use client";

import { MarketplaceFeatureBoundary } from "../../_components/marketplace-feature-boundary";

export default function FreightLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <MarketplaceFeatureBoundary feature="shippingCostMonitoring">
      {children}
    </MarketplaceFeatureBoundary>
  );
}

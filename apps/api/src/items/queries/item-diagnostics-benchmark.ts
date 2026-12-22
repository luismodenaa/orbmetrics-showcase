import type { ItemDiagnosticKind } from "./item-diagnostics.helpers";

interface BenchmarkListing {
  marketplaceAccountId: string;
  categoryId: string | null;
  availableQty: number;
  kind: ItemDiagnosticKind;
  visits: number | null;
  ordersCount: number | null;
  ordersPerVisitPercent: number | null;
}

interface MeasuredListing<T> {
  listing: T;
  visits: number;
  ordersCount: number;
  conversion: number;
}

export interface ItemDiagnosticBenchmark {
  maximumVisits: number;
  conversionPercentile: number;
}

const MIN_COMPARABLE_LISTINGS = 20;
const MIN_CONVERSION_PEERS = 10;
const MIN_VISITS = 30;
const MIN_ORDERS = 3;

function percentileWithoutListing(sorted: number[], value: number, percentile: number): number {
  const index = Math.ceil((sorted.length - 1) * percentile) - 1;
  // An omission at or before this rank shifts the result to the next value.
  return sorted[index] >= value ? sorted[index + 1] : sorted[index];
}

export function compareItemDiagnostics<T extends BenchmarkListing>(listings: T[]) {
  const groups = new Map<string, MeasuredListing<T>[]>();
  for (const listing of listings) {
    const { visits, ordersCount, ordersPerVisitPercent: conversion } = listing;
    if (
      listing.kind === "insufficient_data" || listing.availableQty <= 0 ||
      !listing.categoryId || !visits || ordersCount === null || conversion === null
    ) continue;

    const key = JSON.stringify([listing.marketplaceAccountId, listing.categoryId]);
    const measured = { listing, visits, ordersCount, conversion };
    const group = groups.get(key);
    if (group) group.push(measured);
    else groups.set(key, [measured]);
  }

  const comparable = new Set<T>();
  const opportunities = new Map<T, ItemDiagnosticBenchmark>();
  for (const group of groups.values()) {
    if (group.length <= MIN_COMPARABLE_LISTINGS) continue;

    const visits = group.map((row) => row.visits).sort((a, b) => a - b);
    // A visit-only snapshot can provisionally record zero orders. Use peers
    // with observed orders for conversion until sales coverage has its own marker.
    const conversionPeers = group.filter(
      (row) => row.visits >= MIN_VISITS && row.ordersCount > 0,
    );
    const rates = conversionPeers.map((row) => row.conversion).sort((a, b) => a - b);
    const conversionPeerSet = new Set(conversionPeers);
    for (const row of group) {
      const { listing } = row;
      const isConversionPeer = conversionPeerSet.has(row);
      if (rates.length - Number(isConversionPeer) < MIN_CONVERSION_PEERS) continue;
      comparable.add(listing);
      if (!isConversionPeer || row.ordersCount < MIN_ORDERS || listing.kind === "low_conversion") continue;

      const maximumVisits = percentileWithoutListing(visits, row.visits, 0.25);
      const conversionPercentile = percentileWithoutListing(rates, row.conversion, 0.75);
      if (row.visits <= maximumVisits && row.conversion > conversionPercentile) {
        opportunities.set(listing, { maximumVisits, conversionPercentile });
      }
    }
  }
  return { comparable, opportunities };
}

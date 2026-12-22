import type { Marketplace } from "@prisma/client";

export const POSITIONING_ANALYSIS_JOB_NAME = "ads.positioning.analysis.run";

export const POSITIONING_ANALYSIS_MAX_RESULTS = 150;

export type PositioningAnalysisStatus =
  | "queued"
  | "running"
  | "polling"
  | "assembling"
  | "completed"
  | "failed";

export interface PositioningListingRow {
  itemId: string;
  title: string;
  price: number | null;
  currencyId: string | null;
  thumbnail: string | null;
  permalink: string | null;
  listingTypeId: string | null;
  listingTypeLabel: string | null;
  page: number;
  pagePosition: number;
  position: number;
}

export interface PositioningOwnListingRow extends PositioningListingRow {
  sku: string | null;
}

export interface PositioningSearchResponse {
  query: string;
  marketplace: Marketplace;
  marketplaceAccountId: string;
  sellerName: string | null;
  totalResultsAvailable: number;
  searchedResults: number;
  maxResultsScanned: number;
  resultLimitReached: boolean;
  summary: {
    ownFoundCount: number;
    bestPosition: number | null;
    firstPageOwnCount: number;
  };
  ownResults: PositioningOwnListingRow[];
  topCompetitors: PositioningListingRow[];
}

export interface PositioningAnalysisJobData {
  requestId: string;
  userId: string;
  requestedByUserId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  sellerName: string | null;
  query: string;
  cacheKey: string;
}

export interface PositioningAnalysisState {
  requestId: string;
  jobId: string | null;
  userId: string;
  requestedByUserId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  sellerName: string | null;
  query: string;
  status: PositioningAnalysisStatus;
  progress: number;
  message: string;
  createdAt: string;
  updatedAt: string;
  collectionId?: string | null;
  response?: PositioningSearchResponse | null;
  error?: string | null;
}

export interface PositioningAnalysisHistoryEntry {
  requestId: string;
  marketplaceAccountId: string;
  sellerName: string | null;
  query: string;
  status: PositioningAnalysisStatus;
  progress: number;
  message: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
  bestPosition?: number | null;
  ownFoundCount?: number | null;
  searchedResults?: number | null;
  maxResultsScanned?: number | null;
  response?: PositioningSearchResponse | null;
  error?: string | null;
}

export interface PositioningAnalysisHistoryResponse {
  items: PositioningAnalysisHistoryEntry[];
  ttlSeconds: number;
}

export interface PositioningAnalysisEvent {
  requestId: string;
  state: PositioningAnalysisState;
}

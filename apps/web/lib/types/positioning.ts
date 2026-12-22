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
  marketplace: string;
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

export type PositioningAnalysisStatus =
  | "queued"
  | "running"
  | "polling"
  | "assembling"
  | "completed"
  | "failed";

export interface PositioningAnalysisState {
  requestId: string;
  jobId: string | null;
  userId: string;
  requestedByUserId: string;
  marketplaceAccountId: string;
  marketplace: string;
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

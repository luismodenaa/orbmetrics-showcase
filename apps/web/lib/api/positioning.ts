import type {
  PositioningAnalysisHistoryResponse,
  PositioningAnalysisState,
} from "@/lib/types/positioning";

type ApiErrorPayload = { message?: string; error?: string };

async function readError(response: Response): Promise<Error> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  return Object.assign(
    new Error("Erro ao carregar análise de posicionamento"),
    {
      status: response.status,
      payload,
    },
  );
}

export async function startPositioningAnalysis(params: {
  marketplaceAccountId: string;
  q: string;
  signal?: AbortSignal;
}): Promise<PositioningAnalysisState> {
  let response: Response;
  try {
    response = await fetch("/api/ads/positioning", {
      method: "POST",
      cache: "no-store",
      signal: params.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        marketplaceAccountId: params.marketplaceAccountId,
        q: params.q,
      }),
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    throw Object.assign(
      new Error("Erro ao carregar análise de posicionamento"),
      {
        status: 0,
        payload: {
          message:
            "Não foi possível iniciar a análise de posicionamento agora.",
        } satisfies ApiErrorPayload,
      },
    );
  }

  if (!response.ok) throw await readError(response);
  return response.json() as Promise<PositioningAnalysisState>;
}

export async function getPositioningAnalysisStatus(
  requestId: string,
  signal?: AbortSignal,
): Promise<PositioningAnalysisState> {
  const response = await fetch(`/api/ads/positioning/${requestId}`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw await readError(response);
  return response.json() as Promise<PositioningAnalysisState>;
}

export async function getPositioningAnalysisHistory(
  signal?: AbortSignal,
): Promise<PositioningAnalysisHistoryResponse> {
  const response = await fetch("/api/ads/positioning/history", {
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw await readError(response);
  return response.json() as Promise<PositioningAnalysisHistoryResponse>;
}

export async function deletePositioningAnalysisHistoryEntry(
  requestId: string,
): Promise<void> {
  const response = await fetch(
    `/api/ads/positioning/history/${encodeURIComponent(requestId)}`,
    {
      method: "DELETE",
      cache: "no-store",
    },
  );
  if (!response.ok) throw await readError(response);
}

export function openPositioningAnalysisStream(requestId: string): EventSource {
  return new EventSource(`/api/ads/positioning/${requestId}/stream`);
}

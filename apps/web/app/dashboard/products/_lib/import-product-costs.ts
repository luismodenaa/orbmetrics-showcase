export interface CostImportItem {
  externalId: string;
  marketplace: string;
  marketplaceAccountId: string;
  externalVariationId?: string;
  cost: number;
}

interface CostImportResult {
  processedCount: number;
  error?: string;
}

const MAX_BATCH_ITEMS = 50;
const MAX_BATCH_BYTES = 64 * 1024;
const EMPTY_BODY_BYTES = new TextEncoder().encode('{"items":[]}').byteLength;

function createBatches(items: CostImportItem[]): CostImportItem[][] {
  const encoder = new TextEncoder();
  const batches: CostImportItem[][] = [];
  let batch: CostImportItem[] = [];
  let bytes = EMPTY_BODY_BYTES;

  for (const item of items) {
    const itemBytes = encoder.encode(JSON.stringify(item)).byteLength;
    if (itemBytes + EMPTY_BODY_BYTES > MAX_BATCH_BYTES) {
      throw new Error("Uma linha da planilha excede o tamanho permitido.");
    }

    if (
      batch.length === MAX_BATCH_ITEMS ||
      bytes + itemBytes + (batch.length > 0 ? 1 : 0) > MAX_BATCH_BYTES
    ) {
      batches.push(batch);
      batch = [];
      bytes = EMPTY_BODY_BYTES;
    }

    bytes += itemBytes + (batch.length > 0 ? 1 : 0);
    batch.push(item);
  }

  if (batch.length > 0) batches.push(batch);
  return batches;
}

function responseMessage(payload: unknown): string {
  if (payload && typeof payload === "object" && "message" in payload) {
    const message = payload.message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return "Não foi possível importar os custos. Tente novamente.";
}

export async function importProductCosts(
  items: CostImportItem[],
  onProgress?: (processedCount: number) => void,
): Promise<CostImportResult> {
  let batches: CostImportItem[][];
  try {
    batches = createBatches(items);
  } catch {
    return {
      processedCount: 0,
      error: "Uma linha da planilha excede o tamanho permitido.",
    };
  }

  let processedCount = 0;
  for (const batch of batches) {
    try {
      const response = await fetch("/api/items/bulk-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: batch }),
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        return { processedCount, error: responseMessage(payload) };
      }
    } catch {
      return { processedCount, error: "Falha de conexão durante a importação." };
    }

    processedCount += batch.length;
    onProgress?.(processedCount);
  }

  return { processedCount };
}

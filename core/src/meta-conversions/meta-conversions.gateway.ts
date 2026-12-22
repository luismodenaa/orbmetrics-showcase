import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

export class MetaDeliveryError extends Error {
  constructor(
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(`Meta delivery ${code}`);
  }
}
export interface IMetaConversionsGateway {
  send(payload: Prisma.JsonValue): Promise<void>;
}

@Injectable()
export class MetaConversionsGateway implements IMetaConversionsGateway {
  async send(payload: Prisma.JsonValue): Promise<void> {
    const token = process.env.META_CONVERSIONS_ACCESS_TOKEN?.trim();
    const dataset = process.env.META_PIXEL_ID?.trim();
    const version = process.env.META_CONVERSIONS_API_VERSION?.trim() || "v25.0";
    if (
      !token ||
      !dataset ||
      !/^\d+$/.test(dataset) ||
      !/^v\d+\.0$/.test(version)
    ) {
      throw new MetaDeliveryError("configuration", false);
    }
    const testCode = process.env.META_CONVERSIONS_TEST_EVENT_CODE?.trim();
    if (
      process.env.NODE_ENV === "production" &&
      testCode &&
      process.env.APP_ENV !== "staging"
    ) {
      throw new MetaDeliveryError("test_code_in_production", false);
    }
    let response: Response;
    try {
      response = await fetch(
        `https://graph.facebook.com/${version}/${dataset}/events`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            data: [payload],
            ...(testCode ? { test_event_code: testCode } : {}),
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
    } catch {
      throw new MetaDeliveryError("network", true);
    }
    if (!response.ok)
      throw new MetaDeliveryError(
        `http_${response.status}`,
        response.status === 429 || response.status >= 500,
      );
    let body: { events_received?: number };
    try {
      body = (await response.json()) as { events_received?: number };
    } catch {
      throw new MetaDeliveryError("invalid_response", true);
    }
    if (body.events_received !== 1)
      throw new MetaDeliveryError("not_accepted", true);
  }
}

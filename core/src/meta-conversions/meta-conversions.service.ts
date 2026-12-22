import { allowsMetaMarketing } from "./meta-conversions.policy";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { CaktoBillingGateway } from "../billing/cakto-billing.gateway";
import { MetaConversionsRepository } from "./meta-conversions.repository";
import {
  MetaConversionsGateway,
  MetaDeliveryError,
} from "./meta-conversions.gateway";
import {
  META_CONVERSIONS_ENABLED,
  metaAmount,
  type MetaBrowserEvent,
} from "./meta-conversions.types";

export interface IMetaConversionsService {
  pendingBrowser(userId: string): Promise<MetaBrowserEvent[]>;
  acknowledgeBrowser(userId: string, ids: string[]): Promise<void>;
  dispatch(id: string): Promise<void>;
}

@Injectable()
export class MetaConversionsService implements IMetaConversionsService {
  constructor(
    private readonly repository: MetaConversionsRepository,
    private readonly gateway: MetaConversionsGateway,
    private readonly cakto: CaktoBillingGateway,
  ) {}

  pendingBrowser(userId: string) {
    return this.repository.pendingBrowser(userId);
  }
  acknowledgeBrowser(userId: string, ids: string[]) {
    return this.repository.acknowledgeBrowser(userId, ids);
  }

  async dispatch(id: string): Promise<void> {
    if (!META_CONVERSIONS_ENABLED()) return;
    const claimed = await this.repository.claim(id);
    if (!claimed) return;
    const { event, owner } = claimed;
    if (!allowsMetaMarketing(event.consent, event.userId)) {
      await this.repository.finish(id, owner, "suppressed", "consent");
      return;
    }
    if (
      event.occurredAt.getTime() < Date.now() - 7 * 86400_000 ||
      event.occurredAt.getTime() > Date.now() + 60_000
    ) {
      await this.repository.finish(id, owner, "failed", "event_time");
      return;
    }
    try {
      let payload = event.payload;
      if (event.recoverOrderId) {
        const order = await this.cakto.retrieveOrder(event.recoverOrderId);
        const amount = metaAmount(order.amount);
        if (
          order.id !== event.recoverOrderId ||
          !["paid", "approved"].includes(order.status.toLowerCase()) ||
          amount === null
        ) {
          throw new MetaDeliveryError("payment_not_confirmed", false);
        }
        const frozen = payload as Prisma.JsonObject;
        payload = {
          ...frozen,
          custom_data: {
            ...(frozen.custom_data as Prisma.JsonObject),
            value: amount,
          },
        };
        await this.repository.resolveAmount(
          id,
          owner,
          payload as Prisma.InputJsonValue,
        );
      }
      // Provider hydration may take seconds: read permission again immediately before sending.
      const current = await this.repository.load(id);
      if (!allowsMetaMarketing(current.consent, event.userId)) {
        await this.repository.finish(id, owner, "suppressed", "consent");
        return;
      }
      await this.gateway.send(payload);
      await this.repository.finish(id, owner, "sent");
    } catch (error: unknown) {
      const failure =
        error instanceof MetaDeliveryError
          ? error
          : new MetaDeliveryError("provider_unavailable", true);
      const retry = failure.retryable && event.attempts < 10;
      await this.repository.finish(
        id,
        owner,
        retry ? "pending" : "failed",
        failure.code,
      );
      if (retry) throw failure;
    }
  }
}

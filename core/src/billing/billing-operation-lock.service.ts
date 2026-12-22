import { ConflictException, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "crypto";
import { CacheService } from "../cache/cache.service";
import type { IBillingOperationLock } from "./interfaces/i-billing-operation-lock";

const BILLING_OPERATION_LOCK_TTL_SECONDS = 60;

@Injectable()
export class BillingOperationLockService implements IBillingOperationLock {
  private readonly logger = new Logger(BillingOperationLockService.name);

  constructor(private readonly cache: CacheService) {}

  async runExclusive<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const key = `billing:operation:${userId}`;
    const owner = randomUUID();
    const acquired = await this.cache.setIfAbsentRaw(
      key,
      owner,
      BILLING_OPERATION_LOCK_TTL_SECONDS,
    );
    if (!acquired) {
      throw new ConflictException(
        "Já existe uma alteração de assinatura em andamento. Tente novamente em instantes.",
      );
    }

    try {
      return await operation();
    } finally {
      try {
        await this.cache.deleteIfMatchesRaw(key, owner);
      } catch {
        this.logger.warn(
          "Falha ao liberar lock de billing; o TTL fará a expiração automática.",
        );
      }
    }
  }
}

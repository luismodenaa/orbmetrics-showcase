import { Injectable } from "@nestjs/common";
import { AsyncLocalStorage } from "node:async_hooks";

export interface RequestQueryContext {
  requestId: string;
  method: string;
  path: string;
  startedAt: number;
  queryCount: number;
}

@Injectable()
export class RequestQueryMonitorService {
  private readonly storage = new AsyncLocalStorage<RequestQueryContext>();

  run<T>(context: RequestQueryContext, callback: () => T): T {
    return this.storage.run(context, callback);
  }

  incrementQueryCount(): void {
    const context = this.storage.getStore();
    if (!context) {
      return;
    }
    context.queryCount += 1;
  }

  getCurrentContext(): RequestQueryContext | undefined {
    return this.storage.getStore();
  }
}

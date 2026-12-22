import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { of } from "rxjs";
import { NotificationController } from "@orbmetrics/api/notifications/notification.controller";

describe("NotificationController SSE em modo suporte", () => {
  it("entrega o stream sem registrar, atualizar ou remover presença", () => {
    let connected = false;
    let touched = false;
    let disconnected = false;
    let streamedUserId: string | null = null;
    const controller = new NotificationController(
      {
        createStream: (userId: string) => {
          streamedUserId = userId;
          return of({ data: "ok" });
        },
      } as never,
      {
        connect: async () => {
          connected = true;
        },
        touchConnection: async () => {
          touched = true;
        },
        disconnectConnection: async () => {
          disconnected = true;
        },
      } as never,
    );

    controller
      .stream({
        user: {
          id: "target-user",
          ownerId: null,
          authPurpose: "support_access",
        },
        headers: {
          "user-agent": "support-browser",
          "x-forwarded-for": "203.0.113.10",
        },
      })
      .subscribe();

    assert.equal(streamedUserId, "target-user");
    assert.equal(connected, false);
    assert.equal(touched, false);
    assert.equal(disconnected, false);
  });
});

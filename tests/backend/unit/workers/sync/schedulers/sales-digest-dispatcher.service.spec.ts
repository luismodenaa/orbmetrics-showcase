import * as assert from "node:assert/strict";
import { test } from "node:test";
import { SalesDigestDispatcherService } from "@orbmetrics/workers/sync/schedulers/sales-digest-dispatcher.service";

const eligibleUser = {
  id: "user-1",
  email: "user@example.com",
  name: "User",
  timezone: "America/Sao_Paulo",
  salesDigestMorningEnabled: true,
  salesDigestEveningEnabled: false,
  salesDigestMorningLocalTime: "08:00",
  salesDigestEveningLocalTime: "20:00",
  salesDigestLastMorningSentFor: null,
  salesDigestLastEveningSentFor: null,
  salesDigestMorningEmailEnabled: true,
  salesDigestMorningPushEnabled: true,
  salesDigestEveningEmailEnabled: true,
  salesDigestEveningPushEnabled: true,
  notificationTone: "SERIOUS",
};

test("digest dispatcher retries a retained failed job instead of losing the day", async () => {
  let retries = 0;
  let adds = 0;
  const dispatcher = new SalesDigestDispatcherService(
    {
      getJob: async () => ({
        getState: async () => "failed",
        retry: async () => { retries += 1; },
      }),
      add: async () => { adds += 1; },
    } as never,
    { findEligibleSalesDigestUsers: async () => [eligibleUser] } as never,
  );

  const result = await dispatcher.dispatchSalesDigests({ force: true });

  assert.equal(result.jobsEnqueued, 1);
  assert.equal(retries, 1);
  assert.equal(adds, 0);
});

test("digest dispatcher does not duplicate a retained active job", async () => {
  let retries = 0;
  let adds = 0;
  const dispatcher = new SalesDigestDispatcherService(
    {
      getJob: async () => ({
        getState: async () => "active",
        retry: async () => { retries += 1; },
      }),
      add: async () => { adds += 1; },
    } as never,
    { findEligibleSalesDigestUsers: async () => [eligibleUser] } as never,
  );

  const result = await dispatcher.dispatchSalesDigests({ force: true });

  assert.equal(result.jobsEnqueued, 0);
  assert.equal(retries, 0);
  assert.equal(adds, 0);
});

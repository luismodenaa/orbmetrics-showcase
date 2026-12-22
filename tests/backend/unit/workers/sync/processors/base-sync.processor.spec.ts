import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Job } from "bullmq";
import { BaseSyncProcessor } from "@orbmetrics/workers/sync/processors/base-sync.processor";
import { ControlledRequeueError } from "@orbmetrics/workers/sync/controlled-requeue.error";
import { ShopeeOrderEventualConsistencyError } from "@orbmetrics/core/integrations/shopee/errors/shopee-order-eventual-consistency.error";

interface JobData {
  phase?: string;
  stage?: string;
}

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: "job-1",
    name: "sync",
    queueName: "queue",
    data: { phase: "orders" },
    attemptsStarted: 1,
    attemptsMade: 0,
    opts: { attempts: 3 },
    ...overrides,
  } as never;
}

class Subject extends BaseSyncProcessor<JobData> {
  readonly reports: Array<{
    error: Error;
    job?: Job<JobData>;
    attempt: number;
    configuredAttempts: number;
  }> = [];

  constructor(private readonly executions: Record<string, (...args: never[]) => unknown>) {
    super("Subject", executions as never);
  }

  async process(): Promise<void> {}

  load(
    accountId: string,
    tokenHealth: Record<string, (...args: never[]) => unknown>,
    accounts: Record<string, (...args: never[]) => unknown>,
  ) {
    return this.loadValidAccount(accountId, tokenHealth as never, accounts as never);
  }

  event(service: Record<string, (...args: never[]) => unknown>, payload: object) {
    return this.recordEvent(service as never, payload as never);
  }

  sentry(error: Error, capturedJob?: Job<JobData>) {
    return super.captureOperationalException(error, capturedJob);
  }

  protected captureOperationalException(
    error: Error,
    capturedJob?: Job<JobData>,
    attempt = 1,
    configuredAttempts = 1,
  ): void {
    this.reports.push({ error, job: capturedJob, attempt, configuredAttempts });
  }
}

function executionRecorder() {
  const calls: Array<{ method: string; arguments: unknown[] }> = [];
  const service = {
    recordStartedSafe: async (...arguments_: unknown[]) => {
      calls.push({ method: "started", arguments: arguments_ });
    },
    recordFinishedSafe: async (...arguments_: unknown[]) => {
      calls.push({ method: "finished", arguments: arguments_ });
    },
    markStalledSafe: async (...arguments_: unknown[]) => {
      calls.push({ method: "stalled", arguments: arguments_ });
    },
  };
  return { calls, service };
}

describe("BaseSyncProcessor", () => {
  it("registra ciclo ativo, concluído e stalled sem perder a identidade", async () => {
    const { calls, service } = executionRecorder();
    const subject = new Subject(service as never);
    const active = job({ attemptsStarted: 0, attemptsMade: 2 });
    (subject as never as { _worker: { concurrency: number } })._worker = {
      concurrency: 1,
    };

    subject.updateConcurrency(7);
    await subject.onJobActive(active);
    await subject.onJobStalled("job-1");
    await subject.onJobCompleted(active);
    await subject.onJobStalled("missing");

    assert.equal(
      (subject as never as { _worker: { concurrency: number } })._worker
        .concurrency,
      7,
    );
    assert.deepEqual(
      calls.map((call) => call.method),
      ["started", "stalled", "finished"],
    );
  });

  it("registra falhas controladas e técnicas com tentativas normalizadas", async () => {
    const { calls, service } = executionRecorder();
    const subject = new Subject(service as never);

    await subject.onJobFailed(undefined, new ControlledRequeueError("requeued"));
    const orphanTechnical = new Error("sem job");
    await subject.onJobFailed(undefined, orphanTechnical);
    const orphanNonRetryable = Object.assign(new Error("sem job terminal"), {
      retryable: false,
    });
    await subject.onJobFailed(undefined, orphanNonRetryable);
    await subject.onJobFailed(
      job({ attemptsStarted: 0, attemptsMade: 0, opts: { attempts: 0 } }),
      new ControlledRequeueError("requeued"),
    );
    await subject.onJobFailed(
      job({
        attemptsStarted: 1,
        attemptsMade: 0,
        opts: { attempts: 3 },
        data: { stage: "valid-stage" },
      }),
      new ShopeeOrderEventualConsistencyError(),
    );
    await subject.onJobFailed(job({ attemptsStarted: 1 }), new Error("intermediária"));
    const codedError = Object.assign(new Error("terminal"), {
      name: "ProviderError",
      code: "PROVIDER_DOWN",
    });
    await subject.onJobFailed(
      job({
        attemptsStarted: 3,
        opts: { attempts: 3 },
        data: { phase: "inválida com espaço" },
      }),
      codedError,
    );
    const nonRetryable = Object.assign(new Error("não retryable"), {
      retryable: false,
    });
    await subject.onJobFailed(job({ attemptsStarted: 1 }), nonRetryable);
    const unsafeMetadata = new Error("getter inseguro");
    Object.defineProperty(unsafeMetadata, "retryable", {
      get: () => {
        throw new Error("getter failed");
      },
    });
    await subject.onJobFailed(job({ attemptsStarted: 1 }), unsafeMetadata);

    const finished = calls.filter((call) => call.method === "finished");
    assert.equal(finished.length, 6);
    assert.deepEqual(
      finished.map((call) => call.arguments.slice(1, 3)),
      [
        ["Subject", "failed"],
        ["Subject", "failed"],
        ["Subject", "failed"],
        ["Subject", "failed"],
        ["Subject", "failed"],
        ["Subject", "failed"],
      ],
    );
    assert.deepEqual(
      subject.reports.map((report) => ({
        error: report.error,
        attempt: report.attempt,
        configuredAttempts: report.configuredAttempts,
      })),
      [
        {
          error: orphanTechnical,
          attempt: 1,
          configuredAttempts: 1,
        },
        { error: orphanNonRetryable, attempt: 1, configuredAttempts: 1 },
        { error: codedError, attempt: 3, configuredAttempts: 3 },
        { error: nonRetryable, attempt: 1, configuredAttempts: 3 },
      ],
    );
  });

  it("anexa contexto ao Sentry sem exigir job", () => {
    const subject = new Subject(executionRecorder().service as never);
    subject.sentry(new Error("sem job"));
    subject.sentry(
      Object.assign(new Error("com job"), { code: "PROVIDER_DOWN" }),
      job(),
    );
  });

  it("revalida entitlement e token depois do health check", async () => {
    const subject = new Subject(executionRecorder().service as never);
    const checked: string[] = [];
    const tokenHealth = {
      checkHealth: async (accountId: string) => checked.push(accountId),
    };

    assert.equal(
      await subject.load("missing", tokenHealth as never, {
        findById: async () => null,
      } as never),
      null,
    );
    assert.equal(
      await subject.load("action", tokenHealth as never, {
        findById: async () => ({ isActive: true, actionRequiredReason: "reauth" }),
      } as never),
      null,
    );

    const invalidSequence = [
      { isActive: true, actionRequiredReason: null, tokenStatus: "valid" },
      { isActive: true, actionRequiredReason: null, tokenStatus: "invalid" },
    ];
    assert.equal(
      await subject.load("invalid", tokenHealth as never, {
        findById: async () => invalidSequence.shift(),
      } as never),
      null,
    );

    const valid = {
      id: "account-1",
      isActive: true,
      actionRequiredReason: null,
      tokenStatus: "valid",
    };
    assert.equal(
      await subject.load("valid", tokenHealth as never, {
        findById: async () => valid,
      } as never),
      valid,
    );
    assert.deepEqual(checked, ["invalid", "valid"]);
  });

  it("delega observabilidade sem alterar o payload", async () => {
    let received: unknown;
    const payload = { eventType: "JOB_STARTED" };
    const subject = new Subject(executionRecorder().service as never);

    await subject.event(
      {
        recordSafe: async (value: unknown) => {
          received = value;
        },
      } as never,
      payload,
    );

    assert.equal(received, payload);
  });
});

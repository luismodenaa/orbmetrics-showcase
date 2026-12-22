export class WebPushTransientError extends Error {
  constructor(
    statusCode?: number,
    errorCode?: string,
    readonly cause?: unknown,
  ) {
    const status = statusCode ?? "network";
    const reason = errorCode ? `, code=${errorCode}` : "";
    super(
      `Web Push temporariamente indisponível (status=${status}${reason})`,
    );
    this.name = "WebPushTransientError";
  }
}

export class WebPushProviderError extends Error {
  constructor(
    errorCode: string,
    statusCode: number | undefined,
    readonly cause: unknown,
  ) {
    super(
      `Web Push rejeitado (code=${errorCode}, status=${statusCode ?? "none"})`,
    );
    this.name = "WebPushProviderError";
  }
}

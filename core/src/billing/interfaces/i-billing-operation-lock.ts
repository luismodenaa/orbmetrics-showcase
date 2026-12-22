export interface IBillingOperationLock {
  runExclusive<T>(userId: string, operation: () => Promise<T>): Promise<T>;
}

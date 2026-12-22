/**
 * Canonical key used for account lookup and uniqueness.
 * Provider-specific transformations (dots and plus-addressing) are
 * intentionally excluded because they can merge distinct accounts.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

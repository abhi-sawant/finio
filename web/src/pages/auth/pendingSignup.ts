/**
 * The password just used to sign up, held only until the email code is entered. The server checks
 * the two together, so a code can never activate a password someone else chose. In memory rather
 * than router state, which browsers write to disk with the session history.
 */
let pending: { email: string; password: string } | null = null;

export function setPendingSignup(email: string, password: string): void {
  pending = { email, password };
}

export function pendingSignupPassword(email: string): string {
  return pending?.email === email ? pending.password : '';
}

export function clearPendingSignup(): void {
  pending = null;
}

/**
 * One idempotency key per request, not per click. The server binds a key to the request it first saw, so the key has to
 * follow the request:
 *   - sending the SAME request again (a retry after a dropped connection, a double click, a reload) reuses the key, and
 *     the server answers with the first outcome instead of ringing the sale up twice;
 *   - changing anything in the request (a line, a tender, the customer) is a different request and gets a fresh key.
 * The key is kept in localStorage so a retry after a reload is still the same request. It is forgotten as soon as the
 * server gives a definitive answer, so the next bill, which may look identical, is never mistaken for a replay.
 * There is deliberately no offline queue: money needs the server, so a request that cannot be sent is not stored.
 */

type Stored = { fingerprint: string; key: string };

const storageKey = (scope: string) => `pos.idem.${scope}`;

/** The key for this exact request, minted once and then stable until `forgetIdemKey(scope)`. */
export function idemKeyFor(scope: string, request: unknown): string {
  const fingerprint = JSON.stringify(request);
  try {
    const raw = localStorage.getItem(storageKey(scope));
    if (raw) {
      const s = JSON.parse(raw) as Stored;
      if (s.fingerprint === fingerprint && typeof s.key === 'string') return s.key;
    }
  } catch {
    /* unreadable entry: mint a new key */
  }
  const key = `${scope.replace(/[^a-z0-9-]/gi, '')}-${crypto.randomUUID()}`;
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify({ fingerprint, key } satisfies Stored));
  } catch {
    /* storage full or blocked: the key still holds for this attempt */
  }
  return key;
}

/** Every scope the till uses: a different account starting on this browser inherits none of them. */
export function forgetPosIdemKeys(): void {
  for (const scope of ['possale', 'poshold']) forgetIdemKey(scope);
}

export function forgetIdemKey(scope: string): void {
  try {
    localStorage.removeItem(storageKey(scope));
  } catch {
    /* nothing to forget */
  }
}

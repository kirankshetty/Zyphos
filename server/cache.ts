/**
 * In-process TTL cache — keeps expensive query results in RAM.
 * Short default TTL (30 s) keeps multi-server drift bounded:
 * even without explicit invalidation, stale data disappears quickly.
 * Explicit invalidation via cacheDel / cacheFlushPrefix is used for
 * write paths so reads reflect mutations immediately.
 */

interface CacheEntry { value: any; expiresAt: number }

const _store = new Map<string, CacheEntry>();

export function cacheGet<T>(key: string): T | null {
  const entry = _store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) { _store.delete(key); return null; }
  return entry.value as T;
}

export function cacheSet(key: string, value: any, ttlMs = 30_000): void {
  _store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function cacheDel(key: string): void { _store.delete(key); }

export function cacheFlushPrefix(prefix: string): void {
  for (const key of _store.keys()) {
    if (key.startsWith(prefix)) _store.delete(key);
  }
}

export function cacheSize(): number { return _store.size; }

// Periodic sweep to remove expired entries and prevent memory growth
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of _store.entries()) {
    if (now > entry.expiresAt) _store.delete(key);
  }
}, 60_000).unref();

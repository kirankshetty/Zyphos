/**
 * Two-tier cache:
 *  Tier 1 — Redis (distributed, survives restarts, shared across servers)
 *            Active when REDIS_URL is set.
 *  Tier 2 — In-process TTL Map (zero-infra fallback)
 *            Always available; used when Redis is absent.
 *
 * Both tiers expose the same API: cacheGet / cacheSet / cacheDel / cacheFlushPrefix.
 */

import { getRedis } from "./redis";

// ── In-process store (Tier 2 fallback) ──────────────────────────────────────

interface CacheEntry { value: any; expiresAt: number }
const _store = new Map<string, CacheEntry>();

// Periodic sweep — prevents unbounded memory growth
setInterval(() => {
  const now = Date.now();
  for (const [k, e] of _store.entries()) {
    if (now > e.expiresAt) _store.delete(k);
  }
}, 60_000).unref();

// ── Public API ───────────────────────────────────────────────────────────────

export async function cacheGet<T>(key: string): Promise<T | null> {
  const redis = getRedis();

  if (redis) {
    try {
      const raw = await redis.get(key);
      if (raw == null) return null;
      return JSON.parse(raw) as T;
    } catch {
      // Redis error — fall through to in-process store
    }
  }

  const entry = _store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) { _store.delete(key); return null; }
  return entry.value as T;
}

export async function cacheSet(key: string, value: any, ttlMs = 30_000): Promise<void> {
  const redis = getRedis();

  if (redis) {
    try {
      await redis.set(key, JSON.stringify(value), "PX", ttlMs);
      return;
    } catch {
      // Redis error — fall through to in-process store
    }
  }

  _store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export async function cacheDel(key: string): Promise<void> {
  _store.delete(key);
  const redis = getRedis();
  if (redis) {
    try { await redis.del(key); } catch { /* non-fatal */ }
  }
}

export async function cacheFlushPrefix(prefix: string): Promise<void> {
  // In-process sweep
  for (const k of _store.keys()) {
    if (k.startsWith(prefix)) _store.delete(k);
  }
  // Redis pattern delete
  const redis = getRedis();
  if (redis) {
    try {
      const keys = await redis.keys(`${prefix}*`);
      if (keys.length) await redis.del(...keys);
    } catch { /* non-fatal */ }
  }
}

export function cacheSize(): number { return _store.size; }

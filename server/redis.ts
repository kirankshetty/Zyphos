/**
 * Redis connection factory.
 *
 * When REDIS_URL is set the app uses real Redis (via ioredis) for:
 *  - BullMQ job queue (push-based, no polling)
 *  - Distributed cache (replaces in-memory TTL store in cache.ts)
 *
 * When REDIS_URL is NOT set the app falls back gracefully:
 *  - PG-backed polling queue  (server/job-queue.ts)
 *  - In-process TTL cache     (server/cache.ts)
 */

import Redis from "ioredis";

let _conn: Redis | null = null;

export function getRedis(): Redis | null {
  const url = process.env.REDIS_URL;
  if (!url) return null;

  if (!_conn) {
    _conn = new Redis(url, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: false,
      lazyConnect: true,
      retryStrategy: (times) => (times > 5 ? null : Math.min(times * 500, 3000)),
    });

    _conn.on("connect",  () => console.log("[redis] Connected"));
    _conn.on("error",    (e) => console.error("[redis] Error:", e.message));
    _conn.on("close",    () => console.warn("[redis] Connection closed"));
  }

  return _conn;
}

export function hasRedis(): boolean {
  return !!process.env.REDIS_URL;
}

/** Graceful shutdown — call during process teardown */
export async function closeRedis(): Promise<void> {
  if (_conn) {
    await _conn.quit().catch(() => {});
    _conn = null;
  }
}

import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL must be set");
}

// Explicit pool limits prevent connection exhaustion under load (req 5, 4)
// max:20 leaves headroom for the session store and job queue's own connections
// idleTimeoutMillis: release idle connections back to PG after 30 s
// connectionTimeoutMillis: fail fast rather than queue forever under spike
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  allowExitOnIdle: false,
});

// Surface pool errors so they show up in logs rather than being swallowed silently
pool.on("error", (err) => {
  console.error("[db-pool] Unexpected pool client error:", err.message);
});

export const db = drizzle(pool, { schema });

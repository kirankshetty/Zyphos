// Lets the database pause when nobody is using Zyphos (Neon suspends a compute after about
// 5 minutes without queries, and bills nothing while it is suspended).
//
// Every API request counts as activity. After IDLE_MS without one, the background timers stop
// touching the database unless they have real work: the job queue checks only while jobs may be
// waiting, the schedulers keep their schedules in memory and query only when something is due,
// and the housekeeping scans (self-healing, session cleanup) wait for the next activity.
import type { Request, Response, NextFunction } from "express";

/** Minutes without API requests before Zyphos counts as idle (DB_IDLE_MINUTES, default 10). */
export const IDLE_MS = (Number(process.env.DB_IDLE_MINUTES) || 10) * 60_000;

let lastActivity = Date.now();

export function markActivity(): void {
  lastActivity = Date.now();
}

export function lastActivityAt(): number {
  return lastActivity;
}

/** True when no API request has arrived for IDLE_MS. */
export function isIdle(): boolean {
  return Date.now() - lastActivity > IDLE_MS;
}

/** Express middleware: API requests count as activity (health checks on "/" do not). */
export function activityTracker(req: Request, _res: Response, next: NextFunction): void {
  if (req.path.startsWith("/api/")) lastActivity = Date.now();
  next();
}

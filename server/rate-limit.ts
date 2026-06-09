/**
 * Rate-limiting middleware
 * Lives in its own module to avoid circular imports between index.ts ↔ routes.ts.
 *
 * Tiers:
 *  generalApiLimiter    — 300 req/min per IP across all /api routes
 *  loginRateLimiter     — 10 req / 15 min per IP on /api/auth/login (brute-force guard)
 *  aiApiLimiter         — 30 req/min per IP for AI inference endpoints
 *  orchestrationLimiter — 10 req/min per user for workflow execution (spam guard)
 */

import rateLimit from "express-rate-limit";

export const generalApiLimiter = rateLimit({
  windowMs: 60_000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests. Please slow down and try again." },
  skip: (req) => !req.path.startsWith("/api"),
});

// Login: strict brute-force protection — 10 attempts per 15 min per IP
export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many login attempts. Please wait 15 minutes before trying again." },
  skipSuccessfulRequests: true,
});

// AI inference: LLM calls are expensive — protect the upstream quota
export const aiApiLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "AI API rate limit exceeded. Please wait before making more AI requests." },
});

// Orchestration: each run can spawn many LLM calls — prevent spam
// Use sessionId as the rate-limit key so each authenticated user gets their
// own bucket, not per-IP (avoids IPv6 validation complexity).
export const orchestrationLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Orchestration rate limit exceeded. Maximum 10 executions per minute." },
  keyGenerator: (req) => (req.session as any)?.userId ?? (req.sessionID || "anonymous"),
  validate: { xForwardedForHeader: false, ip: false },
});

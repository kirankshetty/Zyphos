import express, { type Request, Response, NextFunction } from "express";
import { activityTracker } from "./db-idle";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { startScheduler } from "./scheduler";
import { initJobQueue, startJobWorker } from "./job-queue";
import { startBullWorker } from "./bull-worker";
import { attachRelayServer } from "./relay";
import { generalApiLimiter } from "./rate-limit";
import { runSelfHealingMigration } from "./self-healing-migration";
import { runAppStudioMigration } from "./app-studio";
import { runAppAccessMigration } from "./app-access";
import { runAppRbacMigration } from "./app-rbac";
import { runAiModelsMigration } from "./ai-models";
import { runAppEmailMigration } from "./app-email";
import { runAppGuestsMigration } from "./app-guests";
import { runAppFilesMigration } from "./app-files";
import { runHandbookMigration } from "./handbooks";
import { runAppCommandMigration } from "./app-command";
import { runAppCompanyMigration } from "./app-company";
import { runAppUsersMigration } from "./app-users";
import { sealStoredSecrets } from "./secret-box";
import { UPLOADS_DIR, ensureUploadsDir, serveUploadFromBucket, pushUploadsAfterRequest, syncUploads } from "./uploads";
import { moveStoredFiles } from "./app-files";
import { storageSummary } from "./file-store";

const app = express();
const httpServer = createServer(app);

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

// API requests count as activity; while there are none the database may pause (server/db-idle.ts).
app.use(activityTracker);
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: false }));

// Uploaded and generated files (logos, templates, reports). Served from UPLOADS_DIR,
// not the build output, so files saved after a deploy are reachable immediately.
ensureUploadsDir();
// With FILE_STORAGE=s3 (server/file-store.ts) uploads live, encrypted, in the bucket: served from
// there first, and files that requests save to disk are moved there afterwards.
app.use("/uploads", serveUploadFromBucket);
app.use(pushUploadsAfterRequest);
// Custom App pages run in a sandboxed frame (origin "null"): let them read uploaded images (company logos
// for letters and PDFs). Images only; these files are already served without sign-in.
app.use("/uploads", express.static(UPLOADS_DIR, {
  fallthrough: false,
  setHeaders: (res, filePath) => {
    if (/\.(png|jpe?g|gif|webp|svg)$/i.test(filePath)) res.setHeader("Access-Control-Allow-Origin", "*");
  },
}));

// General API rate limit: 300 req / min per IP (req 4, 10)
app.use(generalApiLimiter);

// ── Request Logging ────────────────────────────────────────────────────────────
const SENSITIVE_PATHS = [
  "/api/employees",
  "/api/payroll",
  "/api/attendance",
  "/api/leave-requests",
  "/api/auth",
  "/api/app-guest",
  "/api/dashboard/stats",
];

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      const isSensitive = SENSITIVE_PATHS.some(p => path.startsWith(p));
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (isSensitive) {
        logLine += ` :: [REDACTED - sensitive data]`;
      }
      log(logLine);
    }
  });

  next();
});

(async () => {
  // Initialize PostgreSQL job queue table + critical DB indexes (req 2, 7)
  await initJobQueue();
  await runSelfHealingMigration();
  await runAppStudioMigration();
  await runAppAccessMigration();
  await runAppRbacMigration();
  await runAiModelsMigration();
  await runAppEmailMigration();
  await runAppGuestsMigration();
  await runAppFilesMigration();
  await runHandbookMigration();
  await runAppCommandMigration();
  console.log(`[files] storage: ${storageSummary()}`);
  // Earlier files into the bucket (or encrypted in place); in the background, logged on failure.
  // FILE_MIGRATION=off skips it (e.g. a local server on a database that an older server still reads).
  if (String(process.env.FILE_MIGRATION ?? "").toLowerCase() !== "off") void moveStoredFiles().then(syncUploads).catch((e) => console.error("[files] moving stored files failed:", e?.message));
  await runAppCompanyMigration();
  await runAppUsersMigration();
  await sealStoredSecrets().catch((err) => console.error("[secrets] encrypting stored credentials failed:", err?.message));

  await registerRoutes(httpServer, app);

  // Attach WebSocket relay for Local Connector feature
  attachRelayServer(httpServer);

  // Start BullMQ worker (active when REDIS_URL set, no-op otherwise)
  startBullWorker();
  // Start the PG-backed job worker (fallback when no Redis)
  startJobWorker();
  startScheduler();

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;

    const isRateLimit = status === 429 || String(err?.code).includes("rate_limit") || String(err?.message).toLowerCase().includes("rate limit");
    const message = isRateLimit
      ? "AI rate limit reached. Please wait a moment and try again."
      : (err.message && !err.message.includes("\n") && err.message.length < 300)
        ? err.message
        : "Internal Server Error";

    log(`Error ${status}: ${err.code || err.message || "UNKNOWN"} on ${_req.method} ${_req.path}`, "error");

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
      // SO_REUSEPORT is Linux-only; Node throws ENOTSUP on macOS.
      reusePort: process.platform === "linux",
    },
    () => {
      log(`serving on port ${port}`);
    },
  );
})();

import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { startScheduler } from './scheduler';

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

app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: false }));

const SENSITIVE_PATHS = [
  "/api/employees",
  "/api/payroll",
  "/api/attendance",
  "/api/leave-requests",
  "/api/auth",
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
  await registerRoutes(httpServer, app);
  startScheduler();

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;

    // Build a human-readable message — prefer the error's own message over the generic fallback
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
      reusePort: true,
    },
    () => {
      log(`serving on port ${port}`);
    },
  );
})();

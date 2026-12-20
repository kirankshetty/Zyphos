import fs from "fs";
import path from "path";

// Files committed to the repo (logos, templates) that ship with the build.
const BUNDLED_UPLOADS_DIR = path.join(process.cwd(), "client/public/uploads");

// Where runtime uploads and generated files are written and served from (/uploads/*).
// Locally this is the repo folder; on Render it is a persistent disk (UPLOADS_DIR=/var/data/uploads),
// so files survive deploys and restarts.
export const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : BUNDLED_UPLOADS_DIR;

// Create the folder, and copy in any bundled files the persistent disk doesn't have yet.
export function ensureUploadsDir(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (UPLOADS_DIR === BUNDLED_UPLOADS_DIR || !fs.existsSync(BUNDLED_UPLOADS_DIR)) return;
  for (const name of fs.readdirSync(BUNDLED_UPLOADS_DIR)) {
    const src = path.join(BUNDLED_UPLOADS_DIR, name), dest = path.join(UPLOADS_DIR, name);
    if (fs.statSync(src).isFile() && !fs.existsSync(dest)) fs.copyFileSync(src, dest);
  }
}

// ─── Keeping /uploads in the bucket (FILE_STORAGE=s3, server/file-store.ts) ──────────────────
// Files are still written here first (multer, logos, reports); each is then copied, encrypted,
// to the bucket under uploads/<path>. On a server disk (UPLOADS_DIR set) the local copy is
// removed once the bucket has it; locally the repo folder is left alone. /uploads serves from
// the bucket first, then from this folder.
import type { Request, Response, NextFunction } from "express";
import { objectStoreEnabled, putObject, getObject, objectExists } from "./file-store";

const removeLocalAfterUpload = () => !!process.env.UPLOADS_DIR;
const uploadKey = (rel: string) => `uploads/${rel.split(path.sep).join("/")}`;

/** The path under UPLOADS_DIR, or null if `abs` is outside it. */
function relativeUpload(abs: string): string | null {
  const rel = path.relative(UPLOADS_DIR, path.resolve(abs));
  return !rel || rel.startsWith("..") || path.isAbsolute(rel) ? null : rel;
}

const pushing = new Map<string, Promise<void>>();

/** Copies a file written under UPLOADS_DIR into the bucket (then drops the disk copy on a server). */
export function pushUpload(abs: string): Promise<void> {
  const rel = relativeUpload(abs);
  if (!rel || !objectStoreEnabled()) return Promise.resolve();
  const running = pushing.get(rel);
  if (running) return running;
  const p = (async () => {
    if (!fs.existsSync(abs)) return;
    const plain = fs.readFileSync(abs);
    await putObject(uploadKey(rel), plain);
    const back = await getObject(uploadKey(rel));
    if (!back || !back.equals(plain)) throw new Error(`${rel} didn't read back from the bucket`);
    servedCache.delete(rel);
    if (removeLocalAfterUpload()) fs.unlinkSync(abs);
  })()
    .catch((e) => console.error(`[files] couldn't move ${rel} to the bucket:`, e?.message))
    .finally(() => pushing.delete(rel));
  pushing.set(rel, p);
  return p;
}

/** At startup: everything still on disk goes to the bucket. */
export async function syncUploads(): Promise<void> {
  if (!objectStoreEnabled() || !fs.existsSync(UPLOADS_DIR)) return;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && !e.name.startsWith(".")) files.push(p);
    }
  };
  walk(UPLOADS_DIR);
  let n = 0;
  for (const f of files) {
    const rel = relativeUpload(f)!;
    if (!removeLocalAfterUpload() && (await objectExists(uploadKey(rel)).catch(() => false))) continue;
    await pushUpload(f);
    n++;
  }
  if (n) console.log(`[files] moved ${n} upload(s) to the bucket`);
}

/** After a request that saved files with multer, move them to the bucket. */
export function pushUploadsAfterRequest(req: Request, res: Response, next: NextFunction) {
  res.on("finish", () => {
    const r = req as any;
    const list = [r.file, ...(Array.isArray(r.files) ? r.files : Object.values(r.files ?? {}).flat())].filter(Boolean);
    for (const f of list) if (f?.path) void pushUpload(f.path);
  });
  next();
}

/** A stored upload's bytes: from disk if it's still here, else from the bucket. */
export async function readUpload(rel: string): Promise<Buffer | null> {
  const clean = path.normalize(rel).replace(/^([/\\])+/, "");
  if (clean.startsWith("..")) return null;
  const abs = path.join(UPLOADS_DIR, clean);
  if (fs.existsSync(abs)) return fs.readFileSync(abs);
  return objectStoreEnabled() ? getObject(uploadKey(clean)) : null;
}

const TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".pdf": "application/pdf", ".csv": "text/csv", ".txt": "text/plain",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xls": "application/vnd.ms-excel",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
// Logos are asked for on every page: keep a few decrypted ones in memory for 10 minutes.
const servedCache = new Map<string, { at: number; bytes: Buffer }>();

/** GET /uploads/*: the bucket first, then the disk (express.static after this). */
export async function serveUploadFromBucket(req: Request, res: Response, next: NextFunction) {
  if (!objectStoreEnabled() || (req.method !== "GET" && req.method !== "HEAD")) return next();
  let rel: string;
  try { rel = path.normalize(decodeURIComponent(req.path)).replace(/^([/\\])+/, ""); } catch { return res.status(400).end(); }
  if (!rel || rel.startsWith("..") || path.basename(rel).startsWith(".")) return res.status(404).end();
  if (fs.existsSync(path.join(UPLOADS_DIR, rel))) return next();
  try {
    let hit = servedCache.get(rel);
    if (!hit || Date.now() - hit.at > 600_000) {
      const bytes = await getObject(uploadKey(rel));
      if (!bytes) return next();
      hit = { at: Date.now(), bytes };
      if (bytes.length < 2 * 1024 * 1024) {
        servedCache.set(rel, hit);
        if (servedCache.size > 100) servedCache.delete(servedCache.keys().next().value!);
      }
    }
    const ext = path.extname(rel).toLowerCase();
    res.setHeader("Content-Type", TYPES[ext] ?? "application/octet-stream");
    res.setHeader("Content-Length", String(hit.bytes.length));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=3600");
    if (/^\.(png|jpe?g|gif|webp|svg)$/.test(ext)) res.setHeader("Access-Control-Allow-Origin", "*");
    if (ext === ".svg") res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.end(req.method === "HEAD" ? undefined : hit.bytes);
  } catch (e: any) {
    console.error("[files] couldn't read", rel, e?.message);
    res.status(502).end();
  }
}

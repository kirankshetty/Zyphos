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
    const dest = path.join(UPLOADS_DIR, name);
    if (!fs.existsSync(dest)) fs.copyFileSync(path.join(BUNDLED_UPLOADS_DIR, name), dest);
  }
}

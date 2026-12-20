// Where Zyphos keeps files: documents that Custom Apps upload (app_files) and everything under
// /uploads (company logos, sign-in pictures, templates, generated reports).
//
// FILE_STORAGE=s3 puts them in an S3-compatible bucket: Cloudflare R2 by default, or any other
// provider that speaks the S3 API (AWS S3, Backblaze B2, Wasabi, MinIO …) through S3_ENDPOINT:
//   S3_ENDPOINT           R2: https://<account id>.r2.cloudflarestorage.com
//                         B2: https://s3.<region>.backblazeb2.com   AWS: leave empty
//   S3_REGION             "auto" for R2 (default), e.g. ap-south-1 for AWS Mumbai
//   S3_BUCKET             one bucket per environment (dev and production apart)
//   S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY
//   S3_FORCE_PATH_STYLE   "true" for MinIO and some other providers
//   S3_PREFIX             optional folder inside the bucket
// Without FILE_STORAGE=s3, files stay where they were (database, the uploads disk).
//
// Every file is encrypted before it leaves the server (AES-256-GCM, a fresh IV per file; key
// from SECRETS_KEY, the same key that seals stored passwords), wherever it is kept: the bucket
// and the database only ever hold ciphertext. The bucket stays private; Zyphos checks access and
// streams the file. Without SECRETS_KEY the bucket isn't used at all.
import crypto from "node:crypto";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";

const MAGIC = Buffer.from("ZYF1");
let fileKey: Buffer | null = null;
const encryptionKey = (): Buffer | null => {
  if (!process.env.SECRETS_KEY) return null;
  return (fileKey ??= crypto.createHash("sha256").update(`zyphos-files:${process.env.SECRETS_KEY}`).digest());
};

export const fileEncryptionEnabled = () => !!encryptionKey();
export const isSealedBytes = (b: Buffer | null | undefined) => !!b && b.length >= 32 && b.subarray(0, 4).equals(MAGIC);

/** Encrypts file bytes: "ZYF1" + IV (12) + tag (16) + ciphertext. Unchanged without SECRETS_KEY. */
export function sealBytes(plain: Buffer): Buffer {
  const key = encryptionKey();
  if (!key || isSealedBytes(plain)) return plain;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), data]);
}

/** Decrypts what sealBytes wrote; anything else (files stored before encryption) is returned as is. */
export function openBytes(stored: Buffer): Buffer {
  if (!isSealedBytes(stored)) return stored;
  const key = encryptionKey();
  if (!key) throw new Error("This file is encrypted and SECRETS_KEY is not set on this server");
  const d = crypto.createDecipheriv("aes-256-gcm", key, stored.subarray(4, 16));
  d.setAuthTag(stored.subarray(16, 32));
  return Buffer.concat([d.update(stored.subarray(32)), d.final()]);
}

// ─── The bucket ──────────────────────────────────────────────────────────────

let client: S3Client | null = null;
let warned = false;

export function objectStoreEnabled(): boolean {
  if (String(process.env.FILE_STORAGE ?? "").trim().toLowerCase() !== "s3") return false;
  const missing = ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "SECRETS_KEY"].filter((k) => !process.env[k]);
  if (missing.length) {
    if (!warned) console.error(`[files] FILE_STORAGE=s3 but ${missing.join(", ")} not set: files stay in the database and on disk`);
    warned = true;
    return false;
  }
  return true;
}

const env = (k: string) => (process.env[k] ?? "").trim();

function s3(): S3Client {
  return (client ??= new S3Client({
    region: env("S3_REGION") || "auto",
    endpoint: env("S3_ENDPOINT") || undefined,
    forcePathStyle: String(process.env.S3_FORCE_PATH_STYLE ?? "").toLowerCase() === "true",
    credentials: { accessKeyId: env("S3_ACCESS_KEY_ID"), secretAccessKey: env("S3_SECRET_ACCESS_KEY") },
    // Only the checksums S3-compatible providers (R2, B2, MinIO) all accept.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  }));
}

const fullKey = (key: string) => `${(process.env.S3_PREFIX ?? "").replace(/^\/+|\/+$/g, "")}${process.env.S3_PREFIX ? "/" : ""}${key}`;
const notFound = (e: any) => e?.name === "NoSuchKey" || e?.name === "NotFound" || e?.$metadata?.httpStatusCode === 404;

/** Encrypts and stores a file. The object's metadata carries nothing readable but its size. */
export async function putObject(key: string, plain: Buffer): Promise<void> {
  const body = sealBytes(plain);
  if (!isSealedBytes(body)) throw new Error("File encryption is not available (SECRETS_KEY)");
  await s3().send(new PutObjectCommand({ Bucket: env("S3_BUCKET"), Key: fullKey(key), Body: body, ContentType: "application/octet-stream" }));
}

/** The decrypted file, or null if the bucket doesn't have it. */
export async function getObject(key: string): Promise<Buffer | null> {
  try {
    const r = await s3().send(new GetObjectCommand({ Bucket: env("S3_BUCKET"), Key: fullKey(key) }));
    const bytes = Buffer.from(await (r.Body as any).transformToByteArray());
    return openBytes(bytes);
  } catch (e) {
    if (notFound(e)) return null;
    throw e;
  }
}

export async function objectExists(key: string): Promise<boolean> {
  try {
    await s3().send(new HeadObjectCommand({ Bucket: env("S3_BUCKET"), Key: fullKey(key) }));
    return true;
  } catch (e) {
    if (notFound(e)) return false;
    throw e;
  }
}

export async function deleteObject(key: string): Promise<void> {
  try { await s3().send(new DeleteObjectCommand({ Bucket: env("S3_BUCKET"), Key: fullKey(key) })); }
  catch (e) { if (!notFound(e)) throw e; }
}

/** A short description for logs and the health check (never the keys). */
export function storageSummary(): string {
  if (!objectStoreEnabled()) return `database and disk${fileEncryptionEnabled() ? " (files encrypted)" : " (SECRETS_KEY missing: not encrypted)"}`;
  const host = process.env.S3_ENDPOINT ? new URL(process.env.S3_ENDPOINT).host.replace(/^[^.]+\.r2\./, "<account>.r2.") : "AWS S3";
  return `bucket ${process.env.S3_BUCKET} at ${host}, encrypted`;
}

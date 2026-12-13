// Encrypts stored credentials (email account passwords, integration keys and tokens) with
// AES-256-GCM. Sealed values look like "enc:v1:<iv>:<tag>:<data>" (base64), so plain values
// written before encryption still read correctly until the startup migration seals them.
//
// The key is SECRETS_KEY (any long random string; hashed to 32 bytes). Every server that shares
// a database needs the same SECRETS_KEY (e.g. a local .env and the dev server on the dev DB).
// Without SECRETS_KEY nothing is encrypted (values stay as they are). Changing or losing the key
// makes sealed values unreadable: the accounts must then be entered again.
import crypto from "node:crypto";
import { pool } from "./db";

const PREFIX = "enc:v1:";
let cachedKey: Buffer | null = null;

export const encryptionEnabled = () => !!process.env.SECRETS_KEY;

function key(): Buffer {
  if (cachedKey) return cachedKey;
  const source = process.env.SECRETS_KEY;
  if (!source) throw new Error("SECRETS_KEY is not set");
  cachedKey = crypto.createHash("sha256").update(`zyphos-secrets:${source}`).digest();
  return cachedKey;
}

export const isSealed = (v: unknown): v is string => typeof v === "string" && v.startsWith(PREFIX);

export function seal(value: string | null | undefined): string | null | undefined {
  if (value == null || value === "" || isSealed(value) || !encryptionEnabled()) return value;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return `${PREFIX}${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}

export function open(value: string | null | undefined): string | null | undefined {
  if (!isSealed(value)) return value;
  if (!encryptionEnabled()) {
    console.error("[secrets] a stored credential is encrypted but SECRETS_KEY is not set");
    return "";
  }
  try {
    const [iv, tag, data] = value.slice(PREFIX.length).split(":").map((s) => Buffer.from(s, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    console.error("[secrets] a stored credential could not be decrypted (was SECRETS_KEY changed?)");
    return "";
  }
}

// Fields of an integration's auth settings that hold secrets.
export const SECRET_FIELD = /(secret|password|token|keyvalue|apikey|api_key|privatekey|private_key)/i;

function mapSecrets(obj: any, fn: (v: string) => any): any {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return obj;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) out[k] = SECRET_FIELD.test(k) && typeof v === "string" && v ? fn(v) : v;
  return out;
}
export const sealSecrets = (obj: any) => mapSecrets(obj, (v) => seal(v));
export const openSecrets = (obj: any) => mapSecrets(obj, (v) => open(v));

/** What the browser may see of stored auth settings: secrets replaced by MASK. */
export const MASK = "••••••••";
export const maskStoredSecrets = (obj: any) => mapSecrets(obj, () => MASK);

/** An edit that sends MASK back for a secret keeps the stored value. */
export function mergeSecrets(incoming: any, stored: any): any {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return incoming;
  const out: Record<string, any> = { ...incoming };
  for (const [k, v] of Object.entries(incoming)) {
    if (SECRET_FIELD.test(k) && (v === MASK || v === "***") && stored && typeof stored === "object") out[k] = stored[k];
  }
  return out;
}

/** Seal credentials stored before encryption (runs at startup; quick when nothing is left). */
export async function sealStoredSecrets(): Promise<void> {
  if (!encryptionEnabled()) {
    console.warn("[secrets] SECRETS_KEY is not set: email passwords and integration keys are stored unencrypted");
    return;
  }
  const client = await pool.connect();
  try {
    const emails = await client.query(`SELECT id, password FROM email_configs WHERE password IS NOT NULL AND password <> '' AND password NOT LIKE 'enc:v1:%'`);
    for (const r of emails.rows) await client.query(`UPDATE email_configs SET password = $2 WHERE id = $1`, [r.id, seal(r.password)]);
    const ints = await client.query(`SELECT id, auth_config FROM integrations WHERE auth_config IS NOT NULL`);
    let n = 0;
    for (const r of ints.rows) {
      const sealed = sealSecrets(r.auth_config);
      if (JSON.stringify(sealed) !== JSON.stringify(r.auth_config)) {
        await client.query(`UPDATE integrations SET auth_config = $2 WHERE id = $1`, [r.id, JSON.stringify(sealed)]);
        n++;
      }
    }
    if (emails.rowCount || n) console.log(`[secrets] encrypted ${emails.rowCount} email password(s) and ${n} integration credential set(s)`);
  } finally {
    client.release();
  }
}

// Files that Custom App pages upload (zyphos.files): ID proofs, certificates, signed letters …
//
// Kept per app, company and environment, like app_records: the details in app_files, the bytes
// encrypted (server/file-store.ts) in the bucket (FILE_STORAGE=s3, app_files.storage_key) or in
// app_files.content. A file is usually attached to a record (collection + record id) and then
// follows that record's access: whoever may see the record may see its files (for example
// a candidate's documents on their joining form: the candidate and HR). A file without a
// record is seen only by whoever uploaded it and by people with full access.
// The routes are in app-runtime.ts, which knows each user's access.
import { pool } from "./db";
import { objectStoreEnabled, putObject, getObject, deleteObject, sealBytes, openBytes, isSealedBytes, fileEncryptionEnabled } from "./file-store";

const q = async (sql: string, params: any[] = []) => (await pool.query(sql, params)).rows;

export const FILE_LIMITS = { fileBytes: 10 * 1024 * 1024, appCompanyBytes: 2 * 1024 * 1024 * 1024 };

export async function runAppFilesMigration(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_files (
      id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
      app_id VARCHAR NOT NULL,
      company_id VARCHAR,
      env TEXT NOT NULL,
      collection TEXT,
      record_id VARCHAR,
      folder TEXT,
      name TEXT NOT NULL,
      content_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      content BYTEA NOT NULL,
      uploaded_by VARCHAR,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS app_files_record ON app_files (app_id, company_id, env, collection, record_id);
    CREATE INDEX IF NOT EXISTS app_files_uploader ON app_files (app_id, company_id, env, uploaded_by);
    ALTER TABLE app_files ADD COLUMN IF NOT EXISTS storage_key TEXT;
    ALTER TABLE app_files ALTER COLUMN content DROP NOT NULL;
  `);
}

const objectKey = (r: { id: string; app_id: string; company_id: string | null; env: string }) =>
  `app-files/${r.app_id}/${r.company_id ?? "platform"}/${r.env}/${r.id}`;

/** Stores a new file's bytes (encrypted) and returns the columns to write. */
export async function storeFileContent(row: { id: string; app_id: string; company_id: string | null; env: string }, plain: Buffer) {
  if (objectStoreEnabled()) {
    const key = objectKey(row);
    await putObject(key, plain);
    return { content: null as Buffer | null, storageKey: key as string | null };
  }
  return { content: sealBytes(plain), storageKey: null as string | null };
}

/** A file's bytes, decrypted, wherever they are kept. */
export async function readFileContent(f: { content?: Buffer | null; storageKey?: string | null }): Promise<Buffer | null> {
  if (f.storageKey) {
    if (!objectStoreEnabled()) throw new Error("This file is in the file bucket, and this server has no FILE_STORAGE=s3 settings");
    return getObject(f.storageKey);
  }
  return f.content ? openBytes(f.content) : null;
}

async function dropObjects(rows: { storage_key: string | null }[]) {
  for (const r of rows) if (r.storage_key) await deleteObject(r.storage_key).catch((e) => console.error("[files] couldn't delete", r.storage_key, e?.message));
}

export async function deleteFileById(id: string) {
  await dropObjects(await q(`DELETE FROM app_files WHERE id = $1 RETURNING storage_key`, [id]));
}

/**
 * Brings files written earlier up to date, once at startup: into the bucket when it is set up,
 * otherwise encrypted in place. A few at a time; safe to stop and run again.
 */
export async function moveStoredFiles(): Promise<void> {
  const toBucket = objectStoreEnabled();
  if (!toBucket && !fileEncryptionEnabled()) return;
  let moved = 0, sealed = 0;
  for (;;) {
    const rows = toBucket
      ? await q(`SELECT id, app_id, company_id, env, content FROM app_files WHERE storage_key IS NULL AND content IS NOT NULL LIMIT 20`)
      : await q(`SELECT id, content FROM app_files WHERE storage_key IS NULL AND content IS NOT NULL AND substring(content from 1 for 4) <> 'ZYF1'::bytea LIMIT 20`);
    if (!rows.length) break;
    for (const r of rows) {
      const plain = openBytes(r.content);
      if (toBucket) {
        const key = objectKey(r);
        await putObject(key, plain);
        const back = await getObject(key);
        if (!back || !back.equals(plain)) throw new Error(`file ${r.id} didn't read back from the bucket`);
        await q(`UPDATE app_files SET storage_key = $2, content = NULL WHERE id = $1`, [r.id, key]);
        moved++;
      } else if (!isSealedBytes(r.content)) {
        await q(`UPDATE app_files SET content = $2 WHERE id = $1`, [r.id, sealBytes(plain)]);
        sealed++;
      }
    }
  }
  if (moved || sealed) console.log(`[files] ${moved ? `moved ${moved} app file(s) to the bucket` : `encrypted ${sealed} app file(s)`}`);
}

/** What pages get back about a file (never its content). */
export const FILE_COLUMNS = `id, name, content_type AS "contentType", size, folder, collection, record_id AS "recordId",
  uploaded_by AS "uploadedBy", created_at AS "createdAt"`;

export async function storedBytes(appId: string, companyId: string | null, env: string): Promise<number> {
  const [r] = await q(
    `SELECT COALESCE(SUM(size), 0)::bigint AS n FROM app_files WHERE app_id = $1 AND company_id IS NOT DISTINCT FROM $2 AND env = $3`,
    [appId, companyId, env],
  );
  return Number(r.n);
}

/** Files go with their record. */
export async function deleteRecordFiles(appId: string, companyId: string | null, env: string, collection: string, recordId: string) {
  await dropObjects(await q(
    `DELETE FROM app_files WHERE app_id = $1 AND company_id IS NOT DISTINCT FROM $2 AND env = $3 AND collection = $4 AND record_id = $5 RETURNING storage_key`,
    [appId, companyId, env, collection, recordId],
  ));
}

// Files that Custom App pages upload (zyphos.files): ID proofs, certificates, signed letters …
//
// Stored in the database (app_files.content, bytea), per app, company and environment, like
// app_records. A file is usually attached to a record (collection + record id) and then
// follows that record's access: whoever may see the record may see its files (for example
// a candidate's documents on their joining form: the candidate and HR). A file without a
// record is seen only by whoever uploaded it and by people with full access.
// The routes are in app-runtime.ts, which knows each user's access.
import { pool } from "./db";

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
  `);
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
  await q(
    `DELETE FROM app_files WHERE app_id = $1 AND company_id IS NOT DISTINCT FROM $2 AND env = $3 AND collection = $4 AND record_id = $5`,
    [appId, companyId, env, collection, recordId],
  );
}

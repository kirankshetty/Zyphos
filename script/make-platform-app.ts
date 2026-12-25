// Turns a company's Custom App into a platform app that super-admins can give to any company
// (Access Control → Custom Apps → install), without touching the company's data: the former
// owner keeps its live records, files, guests, assignments, standalone address and settings,
// because it gets the app as an install. The builder's preview data and App Studio history
// move to the platform (company NULL), since only super-admins build platform apps.
//
//   npx tsx script/make-platform-app.ts <appId>            # dry run: shows what would change
//   npx tsx script/make-platform-app.ts <appId> --apply    # does it, in one transaction
//
// Needs DATABASE_URL (loaded from .env).
import pg from "pg";

try { process.loadEnvFile(".env"); } catch { /* use the environment */ }

async function main() {
  const appId = process.argv[2];
  const apply = process.argv.includes("--apply");
  if (!appId || !process.env.DATABASE_URL) throw new Error("Usage: npx tsx script/make-platform-app.ts <appId> [--apply] (needs DATABASE_URL)");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const [app] = (await client.query(`SELECT id, name, company_id, page_ids FROM custom_apps WHERE id = $1`, [appId])).rows;
    if (!app) throw new Error("No such app");
    const owner: string | null = app.company_id;
    if (!owner) { console.log(`${app.name} is already a platform app.`); return; }
    const [co] = (await client.query(`SELECT org_name FROM companies WHERE id = $1`, [owner])).rows;
    console.log(`${app.name}: owned by ${co?.org_name ?? owner}. ${apply ? "Applying" : "Dry run"}:`);

    // [what, sql]: each moves builder-level rows from the owner to the platform.
    const steps: [string, string, any[]][] = [
      ["install for the former owner (its data stays its own)", `INSERT INTO app_installs (app_id, company_id, installed_at) VALUES ($1, $2, NOW()) ON CONFLICT DO NOTHING`, [appId, owner]],
      ["app → platform", `UPDATE custom_apps SET company_id = NULL WHERE id = $1 AND company_id = $2`, [appId, owner]],
      ["published pages → platform", `UPDATE custom_pages SET company_id = NULL WHERE id = ANY($1) AND company_id = $2`, [app.page_ids ?? [], owner]],
      ["preview (draft) records → platform", `UPDATE app_records SET company_id = NULL WHERE app_id = $1 AND env = 'draft' AND company_id = $2`, [appId, owner]],
      ["preview (draft) files → platform", `UPDATE app_files SET company_id = NULL WHERE app_id = $1 AND env = 'draft' AND company_id = $2`, [appId, owner]],
      ["App Studio state → platform", `UPDATE app_builder_state SET company_id = NULL WHERE app_id = $1 AND company_id = $2`, [appId, owner]],
      ["App Studio checkpoints → platform", `UPDATE app_checkpoints SET company_id = NULL WHERE app_id = $1 AND company_id = $2`, [appId, owner]],
      ["App Studio messages → platform", `UPDATE app_builder_messages SET company_id = NULL WHERE app_id = $1 AND company_id = $2`, [appId, owner]],
      ["the app's playbook docs → platform", `UPDATE playbook_docs SET company_id = NULL WHERE app_id = $1 AND company_id = $2`, [appId, owner]],
    ];
    await client.query("BEGIN");
    for (const [what, sql, params] of steps) {
      const r = await client.query(sql, params);
      console.log(`  ${String(r.rowCount).padStart(4)}  ${what}`);
    }
    if (apply) { await client.query("COMMIT"); console.log("Done. Restart servers (models and access are cached briefly)."); }
    else { await client.query("ROLLBACK"); console.log("Nothing changed (dry run). Add --apply to do it."); }
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });

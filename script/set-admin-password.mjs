// Set a super-admin's password directly in the database, without the app's
// "current password" check. The new password is typed at a hidden prompt:
// it is never shown, never passed as an argument, and never written to a file.
//
// Usage (in your own terminal, from the repo folder):
//   DATABASE_URL='postgresql://...' node script/set-admin-password.mjs <email>
//
// Hashes with bcrypt (cost 10), the same as the app's login, then signs that
// user out everywhere by deleting their sessions.
import readline from "node:readline";
import pg from "pg";
import bcrypt from "bcryptjs";

const email = process.argv[2];
const url = process.env.DATABASE_URL;
if (!email || !url) {
  console.error("Usage: DATABASE_URL='postgresql://...' node script/set-admin-password.mjs <email>");
  process.exit(1);
}

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.startsWith(question)) rl.output.write(s); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write("\n"); resolve(answer); });
  });
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const host = new URL(url).hostname;
  const { rows } = await client.query(
    "select id, first_name, last_name from users where lower(email) = lower($1)", [email]);
  if (rows.length !== 1) throw new Error(`No super-admin with email ${email} in ${host}`);
  const user = rows[0];
  console.log(`Database: ${host}`);
  console.log(`User:     ${user.first_name} ${user.last_name} <${email}>`);

  const pw = await askHidden("New password: ");
  if (pw.length < 12) throw new Error("Password must be at least 12 characters. Nothing changed.");
  if ((await askHidden("Repeat it:    ")) !== pw) throw new Error("Passwords don't match. Nothing changed.");

  const hash = await bcrypt.hash(pw, 10);
  await client.query("begin");
  await client.query("update users set password = $1 where id = $2", [hash, user.id]);
  const s = await client.query("delete from session where sess->>'userId' = $1", [user.id]);
  await client.query("commit");
  console.log(`Password updated. Signed out of ${s.rowCount} session(s).`);
} catch (err) {
  await client.query("rollback").catch(() => {});
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}

import { defineConfig } from "drizzle-kit";

// Load .env for local runs (Node 21.7+). Hosted environments set real env vars instead.
try { process.loadEnvFile(".env"); } catch {}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

export default defineConfig({
  out: "./migrations",
  schema: "./shared/schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});

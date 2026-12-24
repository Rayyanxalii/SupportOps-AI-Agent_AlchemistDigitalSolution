// Runs a .sql file against DATABASE_URL: node scripts/run-sql.mjs supabase/schema.sql
import { readFile } from "node:fs/promises";
import postgres from "postgres";

const [file] = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!file || !url) {
  console.error(!file ? "Usage: node scripts/run-sql.mjs <file.sql>" : "DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
  process.exit(1);
}
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const sql = postgres(url, { max: 1, ssl: local ? false : "require", prepare: false, onnotice: () => {} });
try {
  await sql.unsafe(await readFile(file, "utf8")).simple();
  console.log(`Applied ${file}`);
} catch (error) {
  console.error(`Failed to apply ${file}: ${error.message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}

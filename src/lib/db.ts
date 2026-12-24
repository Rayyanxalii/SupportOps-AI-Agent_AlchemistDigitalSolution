import postgres from "postgres";

export type Db = postgres.Sql | postgres.TransactionSql;

const globalForDb = globalThis as unknown as { supportopsSql?: postgres.Sql };

/** Lazy so that `next build` works without a database. */
export function db(): postgres.Sql {
  if (globalForDb.supportopsSql) return globalForDb.supportopsSql;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  globalForDb.supportopsSql = postgres(url, {
    ssl: local ? false : "require",
    max: 5,
    idle_timeout: 30,
    connect_timeout: 10,
    prepare: false, // works with both Supabase pooler modes
  });
  return globalForDb.supportopsSql;
}

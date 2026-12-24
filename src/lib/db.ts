import postgres from "postgres";

export type Db = postgres.Sql | postgres.TransactionSql;

// On globalThis so that every route on this instance shares one pool and one count.
const shared = globalThis as unknown as { supportopsDb?: { sql?: postgres.Sql; requests: number } };
const state = (shared.supportopsDb ??= { requests: 0 });

/** Lazy so that `next build` works without a database. */
export function db(): postgres.Sql {
  if (state.sql) return state.sql;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  state.sql = postgres(url, {
    ssl: local ? false : "require",
    max: 4,
    idle_timeout: 20,
    connect_timeout: 5,
    query_timeout: 8, // a database that goes silent becomes an error, not a page that loads forever
    max_pipeline: 1, // Supabase's transaction pooler can stop answering when queries share a connection
    prepare: false, // works with both Supabase pooler modes
  });
  return state.sql;
}

/** Starts over with a new pool, for when the database has stopped answering on the current one. */
export function replaceConnections() {
  const old = state.sql;
  state.sql = undefined;
  void old?.end({ timeout: 5 }).catch(() => {});
}

/**
 * Serverless hosts pause an instance between requests, and connections left open die while it is
 * paused without anyone noticing. So once the last request on this instance is done, its
 * connections are closed. The next query opens a new one.
 */
export async function withConnections<T>(work: () => Promise<T>): Promise<T> {
  state.requests++;
  try {
    return await work();
  } finally {
    state.requests--;
    if (state.requests === 0 && state.sql) {
      const closed = state.sql.close().catch(() => {});
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 1000))]);
    }
  }
}

import { db, withConnections } from "@/lib/db";
import { llmConfigured } from "@/lib/llm";

export const dynamic = "force-dynamic";

export async function GET() {
  const database = await withConnections(databaseReady);
  return Response.json({ status: database ? "ok" : "degraded", database, llmConfigured: llmConfigured() }, { status: database ? 200 : 503 });
}

async function databaseReady() {
  try {
    await db()`select 1 from customers limit 1`;
    return true;
  } catch {
    return false;
  }
}

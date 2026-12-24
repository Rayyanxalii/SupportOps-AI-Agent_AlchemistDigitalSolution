import { z } from "zod";
import { replaceConnections, withConnections } from "./db";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const UNREACHABLE = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EAI_AGAIN", "CONNECT_TIMEOUT", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "QUERY_TIMEOUT"]);

/** Wraps a route handler so every failure becomes a JSON error and details stay in the server log. */
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response>) {
  const respond = async (args: A, firstTry: boolean): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (error) {
      if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
      if (error instanceof z.ZodError)
        return Response.json({ error: error.issues[0]?.message ?? "Invalid input." }, { status: 400 });
      console.error("[api]", error);
      const code = (error as { code?: string })?.code ?? "";
      if (UNREACHABLE.has(code)) {
        replaceConnections();
        // Reading again is always safe, so one lost connection need not reach the visitor.
        if (firstTry && (args[0] as Request | undefined)?.method === "GET") return respond(args, false);
      }
      if (UNREACHABLE.has(code)) return Response.json({ error: "The database cannot be reached. Try again shortly." }, { status: 503 });
      if (code === "42P01") return Response.json({ error: "The database is not set up yet. Run npm run db:setup." }, { status: 503 });
      return Response.json({ error: "Something went wrong on our side. Try again." }, { status: 500 });
    }
  };
  return (...args: A) => withConnections(() => respond(args, true));
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError(400, "Send a valid JSON body.");
  }
  return schema.parse(body);
}

export const ticketIdSchema = z.string().regex(/^TKT-\d{1,12}$/, "Ticket IDs look like TKT-1001.");

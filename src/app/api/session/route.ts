import { z } from "zod";
import { db } from "@/lib/db";
import { ApiError, readJson, route } from "@/lib/http";
import { endSession, startSession } from "@/lib/session";

const body = z.object({ email: z.string("Enter your email address.").trim().toLowerCase().pipe(z.email("Enter a valid email address.")) });

/** Demo sign-in by email only. Replace with Supabase Auth before using real customers. */
export const POST = route(async (request: Request) => {
  const { email } = await readJson(request, body);
  const [customer] = await db()<{ id: string }[]>`select id from customers where email = ${email}`;
  if (!customer) throw new ApiError(404, "No customer has that email.");
  await startSession("customer", customer.id);
  return Response.json({ ok: true });
});

export const DELETE = route(async () => {
  await endSession("customer");
  return Response.json({ ok: true });
});

import { db } from "@/lib/db";
import { ApiError, route, ticketIdSchema } from "@/lib/http";
import { requireCustomer } from "@/lib/session";

export const GET = route(async (_request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const customer = await requireCustomer();
  const id = ticketIdSchema.parse((await ctx.params).id);
  const [ticket] = await db()`select id, status from tickets where id = ${id} and customer_id = ${customer.id}`;
  if (!ticket) throw new ApiError(404, "Conversation not found.");
  const messages = await db()`select id::int, role, content, receipts, created_at from messages where ticket_id = ${id} order by messages.id`;
  return Response.json({ ticket, messages });
});

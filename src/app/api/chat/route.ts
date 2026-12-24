import { z } from "zod";
import { handleMessage } from "@/lib/agent";
import { db } from "@/lib/db";
import { ApiError, readJson, route, ticketIdSchema } from "@/lib/http";
import { requireCustomer } from "@/lib/session";

export const maxDuration = 120;

const body = z.object({
  message: z.string("Write a message first.").trim().min(1, "Write a message first.").max(2000, "Keep messages under 2,000 characters."),
  ticketId: ticketIdSchema.optional(),
});

export const POST = route(async (request: Request) => {
  const customer = await requireCustomer();
  const { message, ticketId } = await readJson(request, body);

  const hourlyLimit = Number(process.env.CHAT_HOURLY_LIMIT) || 60;
  const [usage] = await db()<{ mine: number; everyone: number }[]>`
    select count(*) filter (where t.customer_id = ${customer.id} and m.created_at > now() - interval '10 minutes')::int as mine,
           count(*)::int as everyone
    from messages m join tickets t on t.id = m.ticket_id
    where m.role = 'customer' and m.created_at > now() - interval '1 hour'`;
  if (usage.mine >= 20 || usage.everyone >= hourlyLimit)
    throw new ApiError(429, "Too many messages for now. Wait a few minutes and try again.");

  return Response.json(await handleMessage(customer, message, ticketId));
});

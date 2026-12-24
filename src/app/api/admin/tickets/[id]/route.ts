import { db } from "@/lib/db";
import { ApiError, route, ticketIdSchema } from "@/lib/http";
import { requireAdmin } from "@/lib/session";

export const GET = route(async (_request: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireAdmin();
  const id = ticketIdSchema.parse((await ctx.params).id);
  const sql = db();
  const [ticket] = await sql`
        select t.id, t.customer_request, t.agent_decision, t.status, t.priority, t.handoff_summary, t.created_at, t.updated_at,
          c.name as customer_name, c.email as customer_email, c.account_tier
        from tickets t join customers c on c.id = t.customer_id where t.id = ${id}`;
  if (!ticket) throw new ApiError(404, "Ticket not found.");
  const messages = await sql`select id::int, role, content, receipts, created_at from messages where ticket_id = ${id} order by messages.id`;
  const logs = await sql`
        select id::int, actor, tool_name, input, output, outcome, decision_reason, approval_status, created_at
        from action_logs where ticket_id = ${id} order by action_logs.id`;
  return Response.json({ ticket, messages, logs });
});

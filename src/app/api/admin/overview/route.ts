import { db } from "@/lib/db";
import { route } from "@/lib/http";
import { requireAdmin } from "@/lib/session";

export const GET = route(async () => {
  await requireAdmin();
  const sql = db();
  const approvals = await sql`
        select a.id, a.ticket_id, a.order_id, a.action, a.params, a.risk_reasons, a.agent_summary, a.status, a.created_at,
          c.name as customer_name, o.item_name, o.status as order_status, o.amount::float8 as order_amount, o.refunded_amount::float8 as refunded_amount
        from approvals a join orders o on o.id = a.order_id join customers c on c.id = o.customer_id
        where a.status = 'pending' order by a.created_at`;
  const tickets = await sql`
        select t.id, c.name as customer_name, t.customer_request, t.agent_decision, t.status, t.priority, t.updated_at,
          exists (select 1 from approvals a where a.ticket_id = t.id)
          or exists (select 1 from action_logs l where l.ticket_id = t.id and l.tool_name = 'escalate_to_human' and (l.outcome = 'success' or l.actor = 'system')) as needed_human
        from tickets t join customers c on c.id = t.customer_id order by t.updated_at desc limit 200`;
  return Response.json({ approvals, tickets });
});

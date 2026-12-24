import type { Db } from "./db";
import { money, refundable, type ActionParams, type RefundHistory } from "./policy";
import type { ActionName, Order, Outcome } from "./types";

export const orderColumns = (sql: Db) => sql`
  id, customer_id, item_name, amount::float8 as amount, refunded_amount::float8 as refunded_amount,
  status, is_disputed, shipping_address, carrier, tracking_number, placed_at,
  delivery_date::text as delivery_date, (current_date - delivery_date) as days_since_delivery_date`;

export async function refundHistory(tx: Db, order: Order): Promise<RefundHistory> {
  // An approved request also creates a refund row, so count those once.
  const [row] = await tx<RefundHistory[]>`
    with requests as (
      select a.order_id, a.created_at from approvals a where a.action = 'issue_refund'
      union all
      select r.order_id, r.created_at from refunds r where r.approval_id is null
    )
    select count(*) filter (where q.order_id = ${order.id})::int as "onOrder",
           count(*) filter (where q.created_at > now() - interval '90 days')::int as "byCustomer"
    from requests q join orders o on o.id = q.order_id
    where o.customer_id = ${order.customer_id}`;
  return row;
}

/** Changes the database. Call only after the policy allows it, with the order row locked. */
export async function applyAction(
  tx: Db,
  action: ActionName,
  order: Order,
  params: ActionParams,
  by: { ticketId: string; approvalId?: string },
): Promise<string> {
  if (action === "cancel_order") {
    await tx`update orders set status = 'cancelled', cancel_reason = ${params.reason ?? ""}, updated_at = now() where id = ${order.id}`;
    return `${order.id} cancelled`;
  }
  if (action === "update_shipping_address") {
    await tx`update orders set shipping_address = ${params.new_address!}, updated_at = now() where id = ${order.id}`;
    return `${order.id} will ship to ${params.new_address}`;
  }
  await tx`insert into refunds (order_id, ticket_id, approval_id, amount, reason, executed_by)
    values (${order.id}, ${by.ticketId}, ${by.approvalId ?? null}, ${params.amount!}, ${params.reason ?? ""}, ${by.approvalId ? "manager" : "agent"})`;
  await tx`update orders set refunded_amount = refunded_amount + ${params.amount!}, updated_at = now() where id = ${order.id}`;
  return `${money(params.amount!)} refunded on ${order.id}`;
}

/** What would happen, in words. Built from database values so a manager never relies on model text alone. */
export function describeAction(action: ActionName, order: Order, params: ActionParams, customerName: string): string {
  const item = `${order.item_name} (${order.id})`;
  if (action === "issue_refund")
    return `Refund ${money(params.amount!)} of ${money(refundable(order))} refundable to ${customerName} for ${item}. Reason given: ${params.reason}`;
  if (action === "cancel_order")
    return `Cancel ${item}, ${money(order.amount)}, currently ${order.status}, for ${customerName}. Reason given: ${params.reason}`;
  return `Change the delivery address of ${item} for ${customerName} from "${order.shipping_address}" to "${params.new_address}"`;
}

export function pendingText(action: ActionName, order: Order, params: ActionParams): string {
  const what =
    action === "issue_refund" ? `${money(params.amount!)} refund on ${order.id}`
    : action === "cancel_order" ? `Cancellation of ${order.id}`
    : `Address change on ${order.id}`;
  return `${what} is waiting for manager approval`;
}

/** One line on everything done in a ticket, derived from its audit trail. */
export async function summarizeTicket(tx: Db, ticketId: string) {
  const logs = await tx<{ actor: string; tool_name: string; outcome: Outcome; approval_status: string; result: string | null }[]>`
    select actor, tool_name, outcome, approval_status, output->>'result' as result from action_logs
    where ticket_id = ${ticketId} and actor <> 'manager' order by id`;
  const groups = new Map<string, Set<string>>();
  const add = (label: string, name: string) => groups.set(label, (groups.get(label) ?? new Set()).add(name));
  let escalated = false;
  let found = false;
  let refusedLookup = false;
  for (const l of logs) {
    if (l.tool_name === "lookup_order") {
      found ||= l.outcome === "success";
      refusedLookup ||= l.outcome === "denied";
    } else if (l.tool_name === "escalate_to_human") escalated ||= l.outcome === "success" || l.actor === "system";
    else if (l.approval_status === "pending") add("Paused for approval", l.tool_name);
    else if (l.approval_status === "approved") add("Approved by a manager", l.tool_name);
    else if (l.approval_status === "rejected") add("Rejected by a manager", l.tool_name);
    else if (l.approval_status === "failed") add("Approved but no longer possible", l.tool_name);
    else if (l.outcome === "success") add("Executed", l.tool_name);
    else if (l.result === "already_pending") add("Already waiting for approval", l.tool_name);
    else if (l.outcome === "denied") add("Refused", l.tool_name);
  }
  const parts = [...groups].map(([label, names]) => `${label}: ${[...names].join(", ")}`);
  if (escalated) parts.push("Escalated to a human");
  const decision = parts.join(". ")
    || (found ? "Answered from live order data" : refusedLookup ? "Order not found on this account" : "Replied without order data");
  await tx`update tickets set agent_decision = ${decision} where id = ${ticketId}`;
}

export async function writeLog(
  tx: Db,
  entry: {
    ticketId: string;
    actor?: "agent" | "manager" | "system";
    tool: string;
    input: unknown;
    output: unknown;
    outcome: Outcome;
    reason: string;
    approvalId?: string;
    approvalStatus?: string;
  },
) {
  await tx`insert into action_logs
    (ticket_id, approval_id, actor, tool_name, input, output, outcome, decision_reason, approval_status)
    values (${entry.ticketId}, ${entry.approvalId ?? null}, ${entry.actor ?? "agent"}, ${entry.tool},
      ${tx.json(entry.input as never)}, ${tx.json(entry.output as never)}, ${entry.outcome}, ${entry.reason},
      ${entry.approvalStatus ?? "not_required"})`;
}

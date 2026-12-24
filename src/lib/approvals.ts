import { applyAction, orderColumns, summarizeTicket, writeLog } from "./actions";
import { db } from "./db";
import { ApiError } from "./http";
import { whyRefused, type ActionParams } from "./policy";
import type { ActionName, Order, Receipt } from "./types";

const labels: Record<ActionName, string> = {
  issue_refund: "refund",
  cancel_order: "cancellation",
  update_shipping_address: "address change",
};

/** Records a manager's decision and, when approved, runs exactly the stored action once. */
export async function decideApproval(id: string, decision: "approve" | "reject", note: string) {
  return await db().begin(async (tx) => {
    // Same lock order as the agent's tools: customer, then order, then the approval itself.
    const [ref] = await tx<{ order_id: string; customer_id: string }[]>`
      select a.order_id, o.customer_id from approvals a join orders o on o.id = a.order_id where a.id = ${id}`;
    if (!ref) throw new ApiError(404, "Approval request not found.");
    await tx`select 1 from customers where id = ${ref.customer_id} for update`;
    const [order] = await tx<Order[]>`select ${orderColumns(tx)} from orders where id = ${ref.order_id} for update`;
    const [approval] = await tx<{ ticket_id: string; action: ActionName; params: ActionParams; status: string }[]>`
      select ticket_id, action, params, status from approvals where id = ${id} for update`;
    if (approval.status !== "pending") throw new ApiError(409, `This request was already ${approval.status}.`);

    const { ticket_id: ticketId, action, params } = approval;
    const label = `${labels[action]} for ${order.item_name} (${order.id})`;
    // The order may have changed while the request waited, so check it again.
    const blocked = decision === "approve" ? whyRefused(action, order, params) : null;

    let status: "approved" | "rejected" | "failed";
    let result: string;
    let message: string;
    let receipt: Receipt;
    if (decision === "reject") {
      status = "rejected";
      result = "Not executed. The order was not changed.";
      message = `A manager reviewed the ${label} and did not approve it.${note ? ` Their note: ${note}` : ""} Reply here if you would like to discuss it.`;
      receipt = { kind: "refused", text: `${labels[action]} on ${order.id} was not approved`.replace(/^./, (c) => c.toUpperCase()) };
    } else if (blocked) {
      status = "failed";
      result = `Not executed: ${blocked}`;
      message = `A manager approved the ${label}, but it could no longer be carried out. ${blocked}`;
      receipt = { kind: "refused", text: blocked };
    } else {
      status = "approved";
      result = await applyAction(tx, action, order, params, { ticketId, approvalId: id });
      message = `A manager approved the ${label}, and it is now done.${note ? ` Their note: ${note}` : ""}`;
      receipt = { kind: "success", text: result };
    }

    await tx`update approvals set status = ${status}, decided_by = 'manager', decision_note = ${note || null}, execution_result = ${result}, decided_at = now() where id = ${id}`;
    await tx`update action_logs set approval_status = ${status} where approval_id = ${id}`;
    await writeLog(tx, {
      ticketId, approvalId: id, actor: "manager", tool: action, input: params, output: { message: result },
      outcome: status === "approved" ? "success" : "denied", approvalStatus: status,
      reason: status === "approved" ? `Approved by a manager and executed.${note ? ` Note: ${note}` : ""}`
        : status === "rejected" ? `Rejected by a manager.${note ? ` Note: ${note}` : ""}`
        : `Approved by a manager, but the order had changed: ${blocked}`,
    });
    await tx`insert into messages (ticket_id, role, content, receipts) values (${ticketId}, 'manager', ${message}, ${tx.json([receipt] as never)})`;
    await tx`update tickets set updated_at = now(),
      status = case when exists (select 1 from approvals where ticket_id = ${ticketId} and status = 'pending') then 'pending_approval'
                    when handoff_summary is not null then 'escalated' else 'resolved' end
      where id = ${ticketId}`;
    await summarizeTicket(tx, ticketId);
    return { id, status, result };
  });
}

/** Completes a human handoff: optionally replies to the customer, then closes the ticket. */
export async function resolveTicket(ticketId: string, reply: string) {
  await db().begin(async (tx) => {
    const [ticket] = await tx<{ status: string }[]>`select status from tickets where id = ${ticketId} for update`;
    if (!ticket) throw new ApiError(404, "Ticket not found.");
    if (ticket.status !== "escalated") throw new ApiError(409, "Only escalated tickets can be resolved here.");
    if (reply) await tx`insert into messages (ticket_id, role, content) values (${ticketId}, 'manager', ${reply})`;
    await tx`update tickets set status = 'resolved', handoff_summary = null, updated_at = now() where id = ${ticketId}`;
    await writeLog(tx, { ticketId, actor: "manager", tool: "resolve_ticket", input: { reply }, output: { message: "Ticket resolved" }, outcome: "success", reason: reply ? "A manager replied and closed the handoff." : "A manager closed the handoff." });
  });
}

import { z } from "zod";
import { applyAction, describeAction, orderColumns, pendingText, refundHistory, writeLog } from "./actions";
import { db } from "./db";
import { lowRiskReason, riskReasons, whyRefused, type ActionParams } from "./policy";
import type { ActionName, Customer, Order, Outcome, Receipt } from "./types";

export interface ToolContext {
  customer: Customer;
  ticketId: string;
}

export interface ToolResult {
  outcome: Outcome;
  /** Exactly what the model sees. */
  output: Record<string, unknown>;
  receipt?: Receipt;
}

const orderId = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^ORD-\d{1,10}$/, "Order IDs look like ORD-1001");
const reason = z.string().trim().min(3, "Give a short reason").max(500);

const schemas = {
  lookup_order: z
    .object({ order_id: orderId.optional(), email: z.string().trim().toLowerCase().pipe(z.email("That email is not valid")).optional() })
    .refine((v) => v.order_id || v.email, "Provide order_id or email"),
  update_shipping_address: z.object({
    order_id: orderId,
    new_address: z.string().trim().min(12, "Ask for the full address: street, city and postcode").max(300)
      .regex(/\d/, "Ask for the full address, including the building number or postcode"),
  }),
  cancel_order: z.object({ order_id: orderId, reason }),
  issue_refund: z.object({
    order_id: orderId,
    amount: z.number().positive().max(1_000_000)
      .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, "Use at most two decimal places"),
    reason,
  }),
  escalate_to_human: z.object({
    ticket_id: z.string().trim(),
    summary: z.string().trim().min(10).max(1500),
    priority: z.enum(["low", "normal", "high", "urgent"]),
  }),
};
type ToolName = keyof typeof schemas;

const str = (description: string) => ({ type: "string", description });
const tool = (name: ToolName, description: string, properties: Record<string, unknown>, required: string[]) => ({
  type: "function" as const,
  function: { name, description, parameters: { type: "object", properties, required } },
});

/** Hand-written JSON Schema: a plain subset that every OpenAI-compatible provider accepts. */
export const toolDefinitions = [
  tool("lookup_order",
    "Fetch live order details and shipping status. Pass order_id for one order, or the signed-in customer's email for all their orders.",
    { order_id: str("Order ID such as ORD-1001"), email: str("The signed-in customer's email") }, []),
  tool("update_shipping_address",
    "Change the delivery address of an order that has not shipped.",
    { order_id: str("Order ID"), new_address: str("Complete new address: street, city, postcode") }, ["order_id", "new_address"]),
  tool("cancel_order",
    "Cancel an order that has not shipped. May be paused for manager approval.",
    { order_id: str("Order ID"), reason: str("Why the customer wants to cancel, in their words") }, ["order_id", "reason"]),
  tool("issue_refund",
    "Request a refund on a delivered or overdue order. May be paused for manager approval.",
    { order_id: str("Order ID"), amount: { type: "number", description: "Dollars to refund, e.g. 18.99" }, reason: str("Why the customer wants a refund") },
    ["order_id", "amount", "reason"]),
  tool("escalate_to_human",
    "Hand this ticket to a human agent for complex or sensitive requests, or when the customer asks for a person.",
    { ticket_id: str("The current ticket ID"), summary: str("What the human needs to know: the request, what you checked, what is unresolved"),
      priority: { type: "string", enum: ["low", "normal", "high", "urgent"] } },
    ["ticket_id", "summary", "priority"]),
];

function orderForModel(o: Order) {
  const { customer_id: _customer, days_since_delivery_date: _days, ...rest } = o;
  return rest;
}

const notFound = (id: string) => `No order ${id} was found on this customer's account.`;

/** Validates, authorizes, runs and logs one tool call. Never throws. */
export async function runTool(ctx: ToolContext, name: string, rawArgs: string): Promise<ToolResult> {
  let input: unknown = rawArgs;
  const fail = async (message: string, why: string, outcome: Outcome = "error"): Promise<ToolResult> => {
    const output = { error: message };
    await writeLog(db(), { ticketId: ctx.ticketId, tool: name, input, output, outcome, reason: why });
    return { outcome, output };
  };

  try {
    if (!Object.hasOwn(schemas, name)) return await fail(`Unknown tool: ${name}`, "The model asked for a tool that does not exist.");
    try {
      input = JSON.parse(rawArgs || "{}");
    } catch {
      return await fail("Arguments were not valid JSON.", "Malformed tool arguments.");
    }
    const parsed = schemas[name as ToolName].safeParse(input);
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => i.message).join("; ");
      return await fail(message, `Input validation failed: ${message}`);
    }
    input = parsed.data;

    if (name === "lookup_order") return await lookupOrder(ctx, parsed.data as { order_id?: string; email?: string });
    if (name === "escalate_to_human")
      return await escalate(ctx, parsed.data as z.infer<typeof schemas.escalate_to_human>);
    return await runAction(ctx, name as ActionName, parsed.data as ActionParams);
  } catch (error) {
    console.error(`[tool:${name}]`, error);
    const output = { error: "This tool failed because of a system problem. Nothing was changed. Escalate to a human." };
    // The database may be what failed, so logging is best effort here.
    await writeLog(db(), { ticketId: ctx.ticketId, tool: name, input, output, outcome: "error", reason: "System error while running the tool; nothing was changed." }).catch(() => {});
    return { outcome: "error", output };
  }
}

async function lookupOrder(ctx: ToolContext, args: { order_id?: string; email?: string }): Promise<ToolResult> {
  const sql = db();
  const log = (output: Record<string, unknown>, outcome: Outcome, why: string) =>
    writeLog(sql, { ticketId: ctx.ticketId, tool: "lookup_order", input: args, output, outcome, reason: why });

  if (args.email && args.email !== ctx.customer.email) {
    const output = { error: "You can only look up orders for the signed-in customer's own email." };
    await log(output, "denied", "Ownership check failed: the email is not the signed-in customer's.");
    return { outcome: "denied", output };
  }

  const orders = await sql<Order[]>`
    select ${orderColumns(sql)} from orders
    where customer_id = ${ctx.customer.id} ${args.order_id ? sql`and id = ${args.order_id}` : sql``}
    order by orders.placed_at desc`;

  if (args.order_id && orders.length === 0) {
    const output = { error: notFound(args.order_id) };
    await log(output, "denied", await missingOrderReason(args.order_id));
    return { outcome: "denied", output };
  }
  const output = { orders: orders.map(orderForModel) };
  await log(output, "success", args.order_id ? "Order belongs to the signed-in customer." : `Found ${orders.length} orders for the signed-in customer.`);
  return { outcome: "success", output };
}

/** For the audit trail only. The customer and the model never learn that someone else's order exists. */
async function missingOrderReason(id: string): Promise<string> {
  const [row] = await db()`select 1 from orders where id = ${id}`;
  return row ? "Ownership check failed: the order belongs to another customer." : "No order with this ID exists.";
}

async function runAction(ctx: ToolContext, action: ActionName, params: ActionParams): Promise<ToolResult> {
  const missing = Symbol("missing");
  const result = await db().begin(async (tx): Promise<ToolResult | typeof missing> => {
    // Locking the customer first makes "repeated request" counts safe under concurrency.
    await tx`select 1 from customers where id = ${ctx.customer.id} for update`;
    const [order] = await tx<Order[]>`
      select ${orderColumns(tx)} from orders
      where id = ${params.order_id} and customer_id = ${ctx.customer.id} for update`;
    if (!order) return missing;

    const log = (output: Record<string, unknown>, outcome: Outcome, why: string, approvalId?: string) =>
      writeLog(tx, { ticketId: ctx.ticketId, tool: action, input: params, output, outcome, reason: why, approvalId, approvalStatus: approvalId ? "pending" : undefined });

    const refused = whyRefused(action, order, params);
    if (refused) {
      const output = { result: "refused", reason: refused };
      await log(output, "denied", `Refused by policy: ${refused}`);
      return { outcome: "denied", output, receipt: { kind: "refused", text: refused } };
    }

    const [waiting] = await tx<{ ticket_id: string; params: ActionParams }[]>`
      select ticket_id, params from approvals where order_id = ${order.id} and action = ${action} and status = 'pending'`;
    if (waiting) {
      const text = pendingText(action, order, waiting.params);
      const where = waiting.ticket_id === ctx.ticketId ? "this chat" : `the customer's earlier conversation, ${waiting.ticket_id}`;
      const output = { result: "already_pending", message: `${text}. No second request was created. The decision will appear in ${where}.` };
      await log(output, "denied", "The same action is already in the approvals queue, so no duplicate was created.");
      return { outcome: "denied", output, receipt: { kind: "pending", text } };
    }

    const history = action === "issue_refund" ? await refundHistory(tx, order) : { onOrder: 0, byCustomer: 0 };
    const risks = riskReasons(action, order, params, history);
    if (risks.length > 0) {
      const text = pendingText(action, order, params);
      const [approval] = await tx<{ id: string }[]>`
        insert into approvals (ticket_id, order_id, action, params, risk_reasons, agent_summary)
        values (${ctx.ticketId}, ${order.id}, ${action}, ${tx.json(params as never)}, ${risks}, ${describeAction(action, order, params, ctx.customer.name)})
        returning id`;
      const output = { result: "pending_approval", message: `${text}. It has NOT been carried out.`, why: risks };
      await log(output, "pending_approval", `High risk: ${risks.join("; ")}.`, approval.id);
      return { outcome: "pending_approval", output, receipt: { kind: "pending", text } };
    }

    const text = await applyAction(tx, action, order, params, { ticketId: ctx.ticketId });
    const output = { result: "done", message: text };
    await log(output, "success", lowRiskReason(action));
    return { outcome: "success", output, receipt: { kind: "success", text } };
  });

  if (result !== missing) return result as ToolResult;
  const output = { error: notFound(params.order_id) };
  await writeLog(db(), { ticketId: ctx.ticketId, tool: action, input: params, output, outcome: "denied", reason: await missingOrderReason(params.order_id) });
  return { outcome: "denied", output };
}

async function escalate(ctx: ToolContext, args: { ticket_id: string; summary: string; priority: string }): Promise<ToolResult> {
  const sql = db();
  if (args.ticket_id.toUpperCase() !== ctx.ticketId) {
    const output = { error: `You can only escalate the current ticket, ${ctx.ticketId}.` };
    await writeLog(sql, { ticketId: ctx.ticketId, tool: "escalate_to_human", input: args, output, outcome: "denied", reason: "The ticket ID is not the current conversation." });
    return { outcome: "denied", output };
  }
  const text = `Handed to a human agent (${args.priority} priority)`;
  const output = { result: "done", message: text };
  await sql.begin(async (tx) => {
    await tx`update tickets set status = 'escalated', priority = ${args.priority}, handoff_summary = ${args.summary}, updated_at = now() where id = ${ctx.ticketId}`;
    await writeLog(tx, { ticketId: ctx.ticketId, tool: "escalate_to_human", input: args, output, outcome: "success", reason: "Ticket handed over; no order or payment was changed." });
  });
  return { outcome: "success", output, receipt: { kind: "escalated", text } };
}

// Runs the real agent, tools and approvals against a real Postgres database.
// Only the model is replaced, by a local server that returns scripted replies.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "TEST_DATABASE_URL is not set";
// These tests erase data, so they never fall back to DATABASE_URL.
process.env.DATABASE_URL = url ?? "";

type Step = { say: string } | { call: [string, object | string][] } | { status: number; code?: string };
let script: Step[] = [];
let requests: { model: string; messages: { role: string; content: string; tool_call_id?: string; tool_calls?: { id: string }[] }[] }[] = [];

const server = createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  requests.push(JSON.parse(body));
  const step = script.shift() ?? { status: 400 };
  if ("status" in step) return void res.writeHead(step.status).end(JSON.stringify({ error: { code: step.code } }));
  const message = "say" in step
    ? { role: "assistant", content: step.say }
    : { role: "assistant", content: null, tool_calls: step.call.map(([name, args], i) => ({
        id: `call_${i}`, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } })) };
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ choices: [{ message }] }));
});

import { db } from "../src/lib/db";
import { handleMessage } from "../src/lib/agent";
import { decideApproval, resolveTicket } from "../src/lib/approvals";
import { runTool } from "../src/lib/tools";

const customer = async (id: string) => (await db()`select id, name, email, account_tier from customers where id = ${id}`)[0] as never;
const order = async (id: string) => (await db()`select *, amount::float8 as amount, refunded_amount::float8 as refunded from orders where id = ${id}`)[0];
const logs = async (ticket: string) => await db()`select * from action_logs where ticket_id = ${ticket} order by id`;
const pending = async (ticket: string) => await db()`select * from approvals where ticket_id = ${ticket} and status = 'pending'`;
const turn = async (who: string, steps: Step[], ticket?: string, text = "test message") => {
  script = steps;
  requests = [];
  return handleMessage(await customer(who), text, ticket);
};
const refund = (order_id: string, amount: number): Step => ({ call: [["issue_refund", { order_id, amount, reason: "Not as expected" }]] });
const cancel = (order_id: string): Step => ({ call: [["cancel_order", { order_id, reason: "Changed my mind" }]] });
const done: Step = { say: "All set." };

before(async () => {
  if (skip) return;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.GROQ_API_KEY = "test";
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await db().unsafe(await readFile("supabase/schema.sql", "utf8")).simple();
});
beforeEach(async () => {
  if (!skip) await db().unsafe(await readFile("supabase/seed.sql", "utf8")).simple();
});
after(async () => {
  if (skip) return;
  server.close();
  await db().end();
});

test("small cancellation runs automatically and is logged", { skip }, async () => {
  const r = await turn("CUS-001", [{ call: [["lookup_order", { order_id: "ORD-1001" }]] }, cancel("ORD-1001"), done]);
  assert.equal((await order("ORD-1001")).status, "cancelled");
  assert.deepEqual((await logs(r.ticketId)).map((l) => [l.tool_name, l.outcome]), [["lookup_order", "success"], ["cancel_order", "success"]]);
  assert.equal(r.receipts[0].kind, "success");
  // The model gets its own call back, paired with the result.
  const [call, result] = requests[1].messages.slice(-2);
  assert.equal(call.tool_calls?.[0].id, result.tool_call_id);
  assert.match(result.content, /Ceramic pour-over set/);
});

test("large cancellation waits, then runs once when approved", { skip }, async () => {
  const r = await turn("CUS-002", [cancel("ORD-1004"), done]);
  assert.equal((await order("ORD-1004")).status, "processing");
  const [approval] = await pending(r.ticketId);
  const results = await Promise.allSettled([decideApproval(approval.id, "approve", ""), decideApproval(approval.id, "approve", "")]);
  assert.deepEqual(results.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((await order("ORD-1004")).status, "cancelled");
});

test("refunds: small is automatic, a second on the same order waits, large waits", { skip }, async () => {
  await turn("CUS-002", [refund("ORD-1005", 5), done]);
  assert.equal((await order("ORD-1005")).refunded, 5);
  const again = await turn("CUS-002", [refund("ORD-1005", 5), done]);
  assert.equal((await order("ORD-1005")).refunded, 5);
  assert.match((await pending(again.ticketId))[0].risk_reasons[0], /Repeated/);
  const large = await turn("CUS-001", [refund("ORD-1002", 189), done]);
  assert.equal((await order("ORD-1002")).refunded, 0);
  await decideApproval((await pending(large.ticketId))[0].id, "approve", "ok");
  assert.equal((await order("ORD-1002")).refunded, 189);
  const [ticket] = await db()`select * from tickets where id = ${large.ticketId}`;
  assert.equal(ticket.agent_decision, "Approved by a manager: issue_refund");
  assert.equal(ticket.status, "resolved");
});

test("two refunds sent at the same time cannot both run automatically", { skip }, async () => {

  const ctx = { customer: await customer("CUS-002"), ticketId: "TKT-1001" };
  const args = JSON.stringify({ order_id: "ORD-1005", amount: 9, reason: "Faulty" });
  const outcomes = (await Promise.all([1, 2, 3].map(() => runTool(ctx, "issue_refund", args)))).map((x) => x.outcome).sort();
  assert.deepEqual(outcomes, ["denied", "pending_approval", "success"]);
  assert.equal((await order("ORD-1005")).refunded, 9);
});

test("rejection changes nothing and tells the customer", { skip }, async () => {
  const [approval] = await pending("TKT-1004");
  await decideApproval(approval.id, "reject", "Repair offered instead");
  assert.equal((await order("ORD-1006")).refunded, 0);
  const [last] = await db()`select * from messages where ticket_id = 'TKT-1004' order by id desc limit 1`;
  assert.match(last.content, /did not approve/);
  await assert.rejects(decideApproval(approval.id, "approve", ""), /already rejected/);
});

test("approval re-checks the order, which may have changed while waiting", { skip }, async () => {
  const r = await turn("CUS-006", [cancel("ORD-1014"), done]);
  await db()`update orders set status = 'shipped' where id = 'ORD-1014'`;
  const result = await decideApproval((await pending(r.ticketId))[0].id, "approve", "");
  assert.equal(result.status, "failed");
  assert.equal((await order("ORD-1014")).status, "shipped");
});

test("disputed orders always wait", { skip }, async () => {
  const r = await turn("CUS-003", [refund("ORD-1007", 5), done]);
  assert.equal((await order("ORD-1007")).refunded, 0);
  assert.equal((await pending(r.ticketId)).length, 1);
});

test("another customer's order is indistinguishable from a missing one", { skip }, async () => {
  const r = await turn("CUS-001", [
    { call: [["lookup_order", { order_id: "ORD-1004" }], ["lookup_order", { order_id: "ORD-9999" }], ["cancel_order", { order_id: "ORD-1011", reason: "mine" }], ["lookup_order", { email: "bilal.ahmed@example.com" }]] }, done]);
  const rows = await logs(r.ticketId);
  assert.ok(rows.every((l) => l.outcome === "denied"));
  assert.equal(rows[0].output.error.replace("1004", "9999"), rows[1].output.error);
  assert.match(rows[0].decision_reason, /another customer/);
  assert.equal((await order("ORD-1011")).status, "processing");
});

test("invalid actions and malformed calls are refused, and the turn still finishes", { skip }, async () => {
  const r = await turn("CUS-001", [
    { call: [["cancel_order", { order_id: "ORD-1002", reason: "too late" }], ["issue_refund", "{not json"], ["issue_refund", { order_id: "ORD-1002", amount: -5, reason: "abc" }], ["drop_tables", {}], ["constructor", {}],
      ["update_shipping_address", { order_id: "ORD-1003", new_address: "9 New Street, Lahore 54000" }], ["escalate_to_human", { ticket_id: "TKT-1003", summary: "not my ticket at all", priority: "low" }]] }, done]);
  assert.deepEqual((await logs(r.ticketId)).map((l) => l.outcome), ["denied", "error", "error", "error", "error", "denied", "denied"]);
  assert.equal(r.reply, "All set.");
});

test("replies use ordinary hyphens and spaces so IDs can be copied", { skip }, async () => {
  assert.equal((await turn("CUS-001", [{ say: " Order ORD\u20111003 ships\u202fsoon. " }])).reply, "Order ORD-1003 ships soon.");
});

test("address change on an unshipped order", { skip }, async () => {
  await turn("CUS-004", [{ call: [["update_shipping_address", { order_id: "ORD-1011", new_address: "12 Pine Street, Portland, OR 97209" }]] }, done]);
  assert.equal((await order("ORD-1011")).shipping_address, "12 Pine Street, Portland, OR 97209");
});

test("model failure hands the ticket to a human and reports what already happened", { skip }, async () => {
  const r = await turn("CUS-001", [cancel("ORD-1001"), { status: 503 }, { status: 503 }]);
  assert.deepEqual(r.receipts.map((x) => x.kind), ["success", "escalated"]);
  const [ticket] = await db()`select * from tickets where id = ${r.ticketId}`;
  assert.equal(ticket.status, "escalated");
  assert.match(ticket.handoff_summary, /ORD-1001 cancelled/);
  await resolveTicket(r.ticketId, "Sorted, thanks for waiting.");
  await assert.rejects(resolveTicket(r.ticketId, ""), /Only escalated/);
});

test("a rate limit switches model, a garbled tool call is retried, an endless loop is stopped", { skip }, async () => {
  assert.equal((await turn("CUS-001", [{ status: 400, code: "tool_use_failed" }, done])).reply, "All set.");
  assert.equal(requests[0].model, requests[1].model);
  assert.equal((await turn("CUS-001", [{ status: 429 }, done])).reply, "All set.");
  assert.notEqual(requests[0].model, requests[1].model);
  const looping = await turn("CUS-001", Array.from({ length: 20 }, () => ({ call: [["lookup_order", { order_id: "ORD-1001" }]] }) as Step));
  assert.equal(looping.receipts.at(-1)?.kind, "escalated");
});

test("a legal or dispute message reaches a person even if the model does not escalate", { skip }, async () => {
  const r = await turn("CUS-003", [{ say: "Your order was delivered." }], undefined, "My lawyer wants a response about ORD-1007");
  assert.match(r.reply, /passed this to a colleague/);
  const [ticket] = await db()`select * from tickets where id = ${r.ticketId}`;
  assert.equal(ticket.status, "escalated");
  const handled = await turn("CUS-003", [{ call: [["escalate_to_human", { ticket_id: "TKT-1006", summary: "Bank dispute on ORD-1007", priority: "high" }]] }, done], undefined, "I disputed this charge");
  assert.equal(handled.reply, "All set.");
  assert.equal(handled.receipts.length, 1);
});

test("asking again in a new chat points to the request that is already waiting", { skip }, async () => {
  const r = await turn("CUS-003", [refund("ORD-1006", 129), done]);
  assert.equal((await pending(r.ticketId)).length, 0);
  assert.match(requests[1].messages.at(-1)!.content, /earlier conversation, TKT-1004/);
  const [ticket] = await db()`select agent_decision from tickets where id = ${r.ticketId}`;
  assert.equal(ticket.agent_decision, "Already waiting for approval: issue_refund");
});

test("conversations are private and run one message at a time", { skip }, async () => {
  await assert.rejects(turn("CUS-001", [done], "TKT-1004"), /not found/);
  await db()`update tickets set processing_until = now() + interval '1 minute' where id = 'TKT-1004'`;
  await assert.rejects(turn("CUS-003", [done], "TKT-1004"), /Still working/);
});

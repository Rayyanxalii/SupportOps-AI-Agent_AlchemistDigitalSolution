import assert from "node:assert/strict";
import { test } from "node:test";
import { needsPerson, riskReasons, whyRefused } from "../src/lib/policy";
import type { Order } from "../src/lib/types";

const order = (o: Partial<Order> = {}): Order => ({
  id: "ORD-1", customer_id: "CUS-1", item_name: "Thing", amount: 100, refunded_amount: 0, status: "delivered",
  is_disputed: false, shipping_address: "1 Street", carrier: null, tracking_number: null, placed_at: "",
  delivery_date: "2026-01-01", days_since_delivery_date: 5, ...o,
});
const none = { onOrder: 0, byCustomer: 0 };
const refund = (amount: number) => ({ order_id: "ORD-1", amount, reason: "x" });

test("the $50 line: 49.99 is automatic, 50.00 needs a manager", () => {
  assert.equal(riskReasons("issue_refund", order(), refund(49.99), none).length, 0);
  assert.equal(riskReasons("issue_refund", order(), refund(50), none).length, 1);
  const cancel = { order_id: "ORD-1", reason: "x" };
  assert.equal(riskReasons("cancel_order", order({ status: "pending", amount: 49.99 }), cancel, none).length, 0);
  assert.equal(riskReasons("cancel_order", order({ status: "pending", amount: 50 }), cancel, none).length, 1);
});

test("disputes and repeated refunds are high risk at any amount", () => {
  assert.equal(riskReasons("issue_refund", order({ is_disputed: true }), refund(5), none).length, 1);
  assert.equal(riskReasons("update_shipping_address", order({ is_disputed: true }), { order_id: "ORD-1" }, none).length, 1);
  assert.equal(riskReasons("issue_refund", order(), refund(5), { onOrder: 1, byCustomer: 1 }).length, 1);
  assert.equal(riskReasons("issue_refund", order(), refund(5), { onOrder: 0, byCustomer: 1 }).length, 0);
  assert.equal(riskReasons("issue_refund", order(), refund(5), { onOrder: 0, byCustomer: 2 }).length, 1);
});

test("shipped, delivered and cancelled orders cannot be cancelled or readdressed", () => {
  for (const status of ["shipped", "delivered", "cancelled"] as const) {
    assert.ok(whyRefused("cancel_order", order({ status }), { order_id: "ORD-1" }), status);
    assert.ok(whyRefused("update_shipping_address", order({ status }), { order_id: "ORD-1" }), status);
  }
  assert.equal(whyRefused("cancel_order", order({ status: "processing" }), { order_id: "ORD-1" }), null);
});

test("sensitive messages are recognised without tripping on names and addresses", () => {
  for (const text of ["my lawyer will call", "I DISPUTED the charge", "this is a scam", "I'll sue you", "it caught fire", "see you in small claims"]) assert.ok(needsPerson(text), text);
  for (const text of ["Send it to Sue Smith, 4 Court Road", "House 9, Police Lines, Lahore 54000", "refund my kettle"]) assert.ok(!needsPerson(text), text);
});

test("refund eligibility", () => {
  assert.equal(whyRefused("issue_refund", order({ days_since_delivery_date: 30 }), refund(100)), null);
  assert.match(whyRefused("issue_refund", order({ days_since_delivery_date: 31 }), refund(5))!, /outside/);
  assert.match(whyRefused("issue_refund", order({ refunded_amount: 60 }), refund(40.01))!, /more than/);
  assert.match(whyRefused("issue_refund", order({ refunded_amount: 100 }), refund(1))!, /in full/);
  assert.match(whyRefused("issue_refund", order({ status: "pending" }), refund(5))!, /not shipped/);
  assert.match(whyRefused("issue_refund", order({ status: "shipped", days_since_delivery_date: 0 }), refund(5))!, /in transit/);
  assert.equal(whyRefused("issue_refund", order({ status: "shipped", days_since_delivery_date: 1 }), refund(5)), null);
});

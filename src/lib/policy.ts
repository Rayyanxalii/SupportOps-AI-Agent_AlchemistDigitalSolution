import type { ActionName, Order } from "./types";

/**
 * Company rules as plain code. The model can propose an action, but only these
 * functions decide whether it runs, waits for a manager, or is refused.
 */
export const AUTO_LIMIT = 50;
export const RETURN_WINDOW_DAYS = 30;

export type ActionParams = {
  order_id: string;
  reason?: string;
  amount?: number;
  new_address?: string;
};

export interface RefundHistory {
  /** Earlier refunds or refund requests on this order. */
  onOrder: number;
  /** Earlier refunds or refund requests by this customer in the last 90 days. */
  byCustomer: number;
}

export const money = (n: number) => `$${n.toFixed(2)}`;
const cents = (n: number) => Math.round(n * 100);
export const refundable = (o: Order) => (cents(o.amount) - cents(o.refunded_amount)) / 100;
const unshipped = (o: Order) => o.status === "pending" || o.status === "processing";

/** Returns why the action is not allowed at all, or null when it is allowed. */
export function whyRefused(action: ActionName, order: Order, params: ActionParams): string | null {
  if (action === "cancel_order") {
    if (order.status === "cancelled") return `${order.id} is already cancelled.`;
    if (!unshipped(order)) return `${order.id} is already ${order.status}, so it can no longer be cancelled.`;
    return null;
  }

  if (action === "update_shipping_address") {
    if (!unshipped(order)) return `${order.id} is already ${order.status}, so its address can no longer be changed.`;
    return null;
  }

  const amount = params.amount ?? 0;
  if (unshipped(order)) return `${order.id} has not shipped, so it has not been charged. Cancel it instead of refunding it.`;
  if (order.status === "cancelled") return `${order.id} was cancelled before it was charged, so there is nothing to refund.`;
  if (refundable(order) <= 0) return `${order.id} has already been refunded in full.`;
  if (cents(amount) <= 0) return "A refund must be more than $0.00.";
  if (cents(amount) > cents(refundable(order)))
    return `${money(amount)} is more than the ${money(refundable(order))} still refundable on ${order.id}.`;

  const days = order.days_since_delivery_date;
  if (order.status === "shipped" && (days === null || days <= 0))
    return `${order.id} is still in transit and not overdue, so it cannot be refunded yet.`;
  if (order.status === "delivered" && days !== null && days > RETURN_WINDOW_DAYS)
    return `${order.id} was delivered ${days} days ago, outside the ${RETURN_WINDOW_DAYS}-day refund window.`;
  return null;
}

/** Reasons a manager must approve. An empty list means the action is low risk. */
export function riskReasons(action: ActionName, order: Order, params: ActionParams, history: RefundHistory): string[] {
  const reasons: string[] = [];
  if (order.is_disputed) reasons.push(`${order.id} is under dispute`);

  if (action === "cancel_order" && cents(order.amount) >= cents(AUTO_LIMIT))
    reasons.push(`Cancelling a ${money(order.amount)} order is at or above the ${money(AUTO_LIMIT)} automatic limit`);

  if (action === "issue_refund") {
    if (cents(params.amount ?? 0) >= cents(AUTO_LIMIT))
      reasons.push(`Refund of ${money(params.amount ?? 0)} is at or above the ${money(AUTO_LIMIT)} automatic limit`);
    if (history.onOrder > 0) reasons.push(`Repeated refund request: ${history.onOrder} earlier on this order`);
    else if (history.byCustomer >= 2)
      reasons.push(`Repeated refund requests: ${history.byCustomer} by this customer in the last 90 days`);
  }
  return reasons;
}

/** Legal, dispute, fraud and safety messages. Words that appear in street addresses are left out on purpose. */
const SENSITIVE =
  /\b(lawyers?|attorneys?|legal action|lawsuit|suing|sue (you|your|the)|small claims|to court|chargebacks?|disput(e|ed|es|ing)|fraud\w*|scam\w*|unsafe|injur\w+|caught fire|electric shock)\b/i;

/** These always reach a person, whatever the model decides. */
export const needsPerson = (message: string) => SENSITIVE.test(message);

export function lowRiskReason(action: ActionName): string {
  if (action === "cancel_order") return `Low risk: unshipped, undisputed and under ${money(AUTO_LIMIT)}.`;
  if (action === "issue_refund") return `Low risk: not a repeat request, undisputed and under ${money(AUTO_LIMIT)}.`;
  return "Low risk: order has not shipped and is undisputed.";
}

export type OrderStatus = "pending" | "processing" | "shipped" | "delivered" | "cancelled";
export type ActionName = "cancel_order" | "issue_refund" | "update_shipping_address";
export type TicketStatus = "open" | "pending_approval" | "escalated" | "resolved";
export type Priority = "low" | "normal" | "high" | "urgent";
export type Outcome = "success" | "denied" | "pending_approval" | "error";

export interface Customer {
  id: string;
  name: string;
  email: string;
  account_tier: string;
}

export interface Order {
  id: string;
  customer_id: string;
  item_name: string;
  amount: number;
  refunded_amount: number;
  status: OrderStatus;
  is_disputed: boolean;
  shipping_address: string;
  carrier: string | null;
  tracking_number: string | null;
  placed_at: string;
  delivery_date: string | null;
  /** Days since delivery_date; negative while it is still in the future. */
  days_since_delivery_date: number | null;
}

/** Shown under an agent reply. Written by the tools, never by the model. */
export interface Receipt {
  kind: "success" | "pending" | "refused" | "escalated";
  text: string;
}

export interface Message {
  id: number;
  role: "customer" | "agent" | "manager";
  content: string;
  receipts: Receipt[];
  created_at: string;
}

export interface TicketSummary {
  id: string;
  customer_name: string;
  customer_request: string;
  agent_decision: string | null;
  status: TicketStatus;
  priority: Priority;
  /** True once a manager had to approve something or take the ticket over. */
  needed_human: boolean;
  updated_at: string;
}

export interface Approval {
  id: string;
  ticket_id: string;
  order_id: string;
  action: ActionName;
  params: Record<string, unknown>;
  risk_reasons: string[];
  agent_summary: string;
  status: "pending" | "approved" | "rejected" | "failed";
  decided_by: string | null;
  decision_note: string | null;
  execution_result: string | null;
  created_at: string;
  decided_at: string | null;
  customer_name: string;
  item_name: string;
  order_status: OrderStatus;
  order_amount: number;
  refunded_amount: number;
}

export interface LogEntry {
  id: number;
  actor: "agent" | "manager" | "system";
  tool_name: string;
  input: unknown;
  output: unknown;
  outcome: Outcome;
  decision_reason: string;
  approval_status: string;
  created_at: string;
}

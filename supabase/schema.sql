-- SupportOps Agent: relational schema for Supabase PostgreSQL.
-- Safe to re-run: creates objects only when missing. Run seed.sql afterwards.

create sequence if not exists public.ticket_number_seq start 1001;

create table if not exists public.customers (
  id            text primary key,
  name          text not null,
  email         text not null unique check (email = lower(email)),
  account_tier  text not null default 'standard' check (account_tier in ('standard', 'gold', 'platinum')),
  created_at    timestamptz not null default now()
);

create table if not exists public.orders (
  id                text primary key,
  customer_id       text not null references public.customers (id) on delete cascade,
  item_name         text not null,
  amount            numeric(10, 2) not null check (amount > 0),
  refunded_amount   numeric(10, 2) not null default 0,
  status            text not null check (status in ('pending', 'processing', 'shipped', 'delivered', 'cancelled')),
  is_disputed       boolean not null default false,
  shipping_address  text not null,
  carrier           text,
  tracking_number   text,
  placed_at         timestamptz not null default now(),
  delivery_date     date,                 -- expected date, or actual date once delivered
  cancel_reason     text,
  updated_at        timestamptz not null default now(),
  -- The database itself refuses to refund more than was paid.
  constraint refund_within_amount check (refunded_amount >= 0 and refunded_amount <= amount)
);
create index if not exists orders_customer_idx on public.orders (customer_id);

-- One ticket per conversation.
create table if not exists public.tickets (
  id                text primary key default ('TKT-' || nextval('public.ticket_number_seq')),
  customer_id       text not null references public.customers (id) on delete cascade,
  customer_request  text not null,
  agent_decision    text,
  status            text not null default 'open' check (status in ('open', 'pending_approval', 'escalated', 'resolved')),
  priority          text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  handoff_summary   text,
  processing_until  timestamptz,          -- short lease: one agent run per ticket at a time
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists tickets_customer_idx on public.tickets (customer_id);
create index if not exists tickets_updated_idx on public.tickets (updated_at desc);

create table if not exists public.messages (
  id          bigint generated always as identity primary key,
  ticket_id   text not null references public.tickets (id) on delete cascade,
  role        text not null check (role in ('customer', 'agent', 'manager')),
  content     text not null,
  receipts    jsonb not null default '[]',  -- outcomes written by the tools, never by the model
  created_at  timestamptz not null default now()
);
create index if not exists messages_ticket_idx on public.messages (ticket_id, id);
create index if not exists messages_created_idx on public.messages (created_at);

-- Human-in-the-loop queue: a proposed action, stored exactly as it would run.
create table if not exists public.approvals (
  id                uuid primary key default gen_random_uuid(),
  ticket_id         text not null references public.tickets (id) on delete cascade,
  order_id          text not null references public.orders (id) on delete cascade,
  action            text not null check (action in ('cancel_order', 'issue_refund', 'update_shipping_address')),
  params            jsonb not null,
  risk_reasons      text[] not null,
  agent_summary     text not null,
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'failed')),
  decided_by        text,
  decision_note     text,
  execution_result  text,
  created_at        timestamptz not null default now(),
  decided_at        timestamptz
);
create index if not exists approvals_ticket_idx on public.approvals (ticket_id);
create index if not exists approvals_order_idx on public.approvals (order_id);
-- The same action can only wait once per order.
create unique index if not exists approvals_one_pending_idx
  on public.approvals (order_id, action) where status = 'pending';

create table if not exists public.refunds (
  id           uuid primary key default gen_random_uuid(),
  order_id     text not null references public.orders (id) on delete cascade,
  ticket_id    text references public.tickets (id) on delete set null,
  approval_id  uuid unique references public.approvals (id) on delete set null,
  amount       numeric(10, 2) not null check (amount > 0),
  reason       text not null,
  executed_by  text not null check (executed_by in ('agent', 'manager')),
  created_at   timestamptz not null default now()
);
create index if not exists refunds_order_idx on public.refunds (order_id);
create index if not exists refunds_ticket_idx on public.refunds (ticket_id);

-- Audit trail: one row per step the agent (or a manager) took.
create table if not exists public.action_logs (
  id               bigint generated always as identity primary key,
  ticket_id        text not null references public.tickets (id) on delete cascade,
  approval_id      uuid references public.approvals (id) on delete set null,
  actor            text not null default 'agent' check (actor in ('agent', 'manager', 'system')),
  tool_name        text not null,
  input            jsonb not null default '{}',
  output           jsonb not null default '{}',
  outcome          text not null check (outcome in ('success', 'denied', 'pending_approval', 'error')),
  decision_reason  text not null,
  approval_status  text not null default 'not_required'
                   check (approval_status in ('not_required', 'pending', 'approved', 'rejected', 'failed')),
  created_at       timestamptz not null default now()
);
create index if not exists action_logs_ticket_idx on public.action_logs (ticket_id, id);
create index if not exists action_logs_approval_idx on public.action_logs (approval_id);

-- Row Level Security with no policies: the public anon key can read nothing.
-- Only the server, which connects with DATABASE_URL, reaches these tables.
alter table public.customers   enable row level security;
alter table public.orders      enable row level security;
alter table public.tickets     enable row level security;
alter table public.messages    enable row level security;
alter table public.approvals   enable row level security;
alter table public.refunds     enable row level security;
alter table public.action_logs enable row level security;

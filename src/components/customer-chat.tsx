"use client";

import { ArrowLeftRight, CheckCheck, PackageX, Plus, Search, SendHorizontal, Truck, Undo2, UserCheck, Users, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Customer, Message, Order, Receipt, TicketStatus } from "@/lib/types";
import { AgentMark, api, AppShell, Avatar, clock, day, errorText, ManagerMark, Receipts, RequestError, Status, toneOf, usd } from "./shared";

interface Account {
  customer: Customer;
  orders: Order[];
  tickets: { id: string; customer_request: string; status: TicketStatus }[];
}
type ChatMessage = Pick<Message, "role" | "content" | "receipts" | "created_at">;

export function CustomerChat() {
  const [account, setAccount] = useState<Account | null>();
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      setAccount(await api<Account>("/api/me"));
      setError("");
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) setAccount(null);
      else setError(errorText(e));
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  async function signOut() {
    await api("/api/session", "DELETE").catch(() => {});
    setAccount(null);
  }

  const problem = error && <p className="alert" role="alert">{error} <button className="link" onClick={refresh}>Retry</button></p>;
  if (account) return <Workspace key={account.customer.id} account={account} refresh={refresh} signOut={signOut} problem={problem} />;
  return (
    <AppShell view="chat">
      {problem}
      {account === undefined && !error && <p className="loading" role="status">Loading your account…</p>}
      {account === null && <SignIn onDone={refresh} />}
    </AppShell>
  );
}

const promises: { icon: LucideIcon; tone: string; title: string; text: string }[] = [
  { icon: Search, tone: "agent", title: "Checks the order", text: "Live status, amount and owner, straight from the database" },
  { icon: CheckCheck, tone: "agent", title: "Handles the small things", text: "Cancellations and refunds under $50 happen right away" },
  { icon: UserCheck, tone: "human", title: "Asks a person", text: "$50 or more, disputes and repeat refunds wait for a manager" },
];

function SignIn({ onDone }: { onDone: () => Promise<void> }) {
  const [customers, setCustomers] = useState<{ name: string; email: string; account_tier: string; orders: number }[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    api<{ customers: NonNullable<typeof customers> }>("/api/demo/customers")
      .then((r) => setCustomers(r.customers))
      .catch((e) => setError(errorText(e)));
  }, []);

  async function choose(email: string) {
    setBusy(email);
    try {
      await api("/api/session", "POST", { email });
      await onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy("");
    }
  }

  return (
    <main className="welcome">
      <section className="pitch">
        <h1>A support agent that acts, and knows when to ask</h1>
        <p className="lede">Tell it what went wrong with an order. It looks the order up, does what it is allowed to do, and brings in a manager for the rest.</p>
        <ol className="route">
          {promises.map(({ icon: Icon, tone, title, text }) => (
            <li key={title}><span className={`stamp t-${tone}`}><Icon aria-hidden /></span><div><h2>{title}</h2><p className="muted">{text}</p></div></li>
          ))}
        </ol>
      </section>
      <section className="picker" aria-labelledby="picker-title">
        <h2 id="picker-title">Choose a customer to chat as</h2>
        <p className="muted small">These people are fictional. Their orders are real rows in the database, and the agent only sees the orders of whoever you pick.</p>
        {error && <p className="alert" role="alert">{error}</p>}
        {!customers && !error && <p className="muted" role="status">Loading customers…</p>}
        <ul className="people">
          {customers?.map((c) => (
            <li key={c.email}>
              <button onClick={() => choose(c.email)} disabled={busy !== ""}>
                <Avatar name={c.name} />
                <span className="person"><strong>{c.name}</strong><span className="muted small">{c.email}</span></span>
                <span className="person-end">
                  <span className={`tier tier-${c.account_tier}`}>{c.account_tier}</span>
                  <span className="muted small">{busy === c.email ? "Signing in…" : `${c.orders} orders`}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function suggestions(orders: Order[]): { icon: LucideIcon; text: string }[] {
  const inTransit = orders.find((o) => o.status === "shipped");
  const unshipped = orders.find((o) => o.status === "pending" || o.status === "processing");
  const delivered = orders.find((o) => o.status === "delivered");
  return [
    ...(inTransit ? [{ icon: Truck, text: `Where is my ${inTransit.item_name.toLowerCase()} (${inTransit.id})?` }] : []),
    ...(unshipped ? [{ icon: PackageX, text: `Please cancel ${unshipped.id}, I no longer need it` }] : []),
    ...(delivered ? [{ icon: Undo2, text: `I'd like a refund for ${delivered.id}, it isn't working` }] : []),
    { icon: Users, text: "Can I speak to a person?" },
  ];
}

const steps = ["pending", "processing", "shipped", "delivered"];

function OrderCard({ order: o }: { order: Order }) {
  const step = steps.indexOf(o.status) + 1; // 0 once cancelled
  const overdue = o.status === "shipped" && (o.days_since_delivery_date ?? 0) > 0;
  const notes = [
    o.delivery_date && o.status === "delivered" && `Delivered ${day(o.delivery_date)}`,
    o.delivery_date && step > 0 && o.status !== "delivered" && `${overdue ? "Overdue, was expected" : "Expected"} ${day(o.delivery_date)}`,
    o.status === "shipped" && o.tracking_number,
    o.refunded_amount > 0 && `${usd(o.refunded_amount)} refunded`,
    o.is_disputed && "Disputed",
  ].filter(Boolean);
  return (
    <li className="order">
      <div className="row"><strong>{o.item_name}</strong><span className="amount">{usd(o.amount)}</span></div>
      <div className="row"><code>{o.id}</code><Status value={o.status} /></div>
      {step > 0 && (
        <div className={`track${overdue ? " late" : ""}`} role="img" aria-label={`Step ${step} of 4: ${o.status}`}>
          {steps.map((s, i) => <span key={s} className={i < step ? "done" : undefined} />)}
        </div>
      )}
      {notes.length > 0 && <p className="muted small">{notes.join(" · ")}</p>}
    </li>
  );
}

function Workspace({ account, refresh, signOut, problem }: { account: Account; refresh: () => Promise<void>; signOut: () => void; problem: React.ReactNode }) {
  const [ticketId, setTicketId] = useState<string>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // Ignores responses for a conversation the customer has since left.
  const current = useRef<string | undefined>(undefined);

  const load = useCallback(async (id: string) => {
    const data = await api<{ messages: ChatMessage[] }>(`/api/tickets/${id}`);
    if (current.current !== id) return;
    setMessages((old) => (old.length === data.messages.length ? old : data.messages));
  }, []);

  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would treat as a cleanup function.
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, sending]);

  // Picks up manager decisions and replies while a conversation is open.
  useEffect(() => {
    if (!ticketId || sending) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      void load(ticketId).catch(() => {});
      void refresh();
    }, 6000);
    return () => clearInterval(timer);
  }, [ticketId, sending, load, refresh]);

  function open(id: string | undefined) {
    current.current = id;
    setTicketId(id);
    setMessages([]);
    setError("");
    if (id) load(id).catch((e) => setError(errorText(e)));
    else input.current?.focus();
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    setError("");
    setDraft("");
    const before = messages;
    setMessages([...before, { role: "customer", content: message, receipts: [], created_at: new Date().toISOString() }]);
    try {
      const result = await api<{ ticketId: string; reply: string; receipts: Receipt[] }>("/api/chat", "POST", { message, ticketId });
      current.current = result.ticketId;
      setTicketId(result.ticketId);
      setMessages((m) => [...m, { role: "agent", content: result.reply, receipts: result.receipts, created_at: new Date().toISOString() }]);
    } catch (e) {
      setMessages(before);
      setDraft(message);
      setError(errorText(e));
    } finally {
      setSending(false);
      await refresh();
      input.current?.focus();
    }
  }

  const { customer, orders, tickets } = account;
  return (
    <AppShell
      view="chat"
      side={tickets.length > 0 && (
        <section className="side-list" aria-labelledby="conversations-title">
          <h2 id="conversations-title">Conversations</h2>
          <ul>
            {tickets.map((t) => (
              <li key={t.id}>
                <button aria-current={t.id === ticketId ? "true" : undefined} disabled={sending} onClick={() => open(t.id)}>
                  <span className={`dot t-${toneOf(t.status)}`} aria-hidden />
                  <span className="side-text">{t.customer_request}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      foot={(
        <div className="side-user">
          <Avatar name={customer.name} />
          <span className="person"><strong>{customer.name}</strong><span>{customer.account_tier} tier</span></span>
          <button className="icon-button" onClick={signOut} aria-label="Switch customer" title="Switch customer"><ArrowLeftRight aria-hidden /></button>
        </div>
      )}
    >
      {problem}
      <main className="workspace">
        <section className="chat" aria-label="Support chat">
          <div className="chat-head">
            <AgentMark />
            <div className="chat-title"><h1>Support agent</h1><p className="muted small">Checks your live orders before it answers</p></div>
            {tickets.length > 0 && (
              <label className="conversation">
                <span className="sr-only">Conversation</span>
                <select value={ticketId ?? ""} disabled={sending} onChange={(e) => open(e.target.value || undefined)}>
                  <option value="">New chat</option>
                  {tickets.map((t) => <option key={t.id} value={t.id}>{t.id}: {t.customer_request.slice(0, 50)}</option>)}
                </select>
              </label>
            )}
            {ticketId && <button className="button" disabled={sending} onClick={() => open(undefined)}><Plus aria-hidden />New chat</button>}
          </div>

          <div className="messages" aria-live="polite">
            {messages.length === 0 && !ticketId && (
              <div className="empty">
                <h2>How can we help, {customer.name.split(" ")[0]}?</h2>
                <p className="muted">Ask about an order, or have one cancelled, refunded or sent to a new address.</p>
                <ul className="starters">
                  {suggestions(orders).map(({ icon: Icon, text }) => <li key={text}><button onClick={() => send(text)}><Icon aria-hidden />{text}</button></li>)}
                </ul>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`message m-${m.role}`}>
                {m.role === "agent" && <AgentMark />}
                {m.role === "manager" && <ManagerMark />}
                <div className="message-body">
                  <p className="meta">{m.role === "customer" ? "You" : m.role === "agent" ? "Support agent" : "Support manager"} <time>{clock(m.created_at)}</time></p>
                  <p className="bubble">{m.content}</p>
                  <Receipts items={m.receipts} />
                </div>
              </div>
            ))}
            {sending && (
              <div className="message m-agent" role="status">
                <AgentMark />
                <div className="message-body"><p className="bubble typing"><span className="sr-only">The agent is checking your orders</span><i /><i /><i /></p></div>
              </div>
            )}
            <div ref={end} />
          </div>

          <div className="composer-wrap">
            {error && <p className="alert" role="alert">{error}</p>}
            <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
              <label className="sr-only" htmlFor="draft">Your message</label>
              <textarea id="draft" ref={input} rows={2} maxLength={2000} value={draft} placeholder="Write a message"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); }
                }} />
              <button className="button primary" disabled={sending || !draft.trim()}><SendHorizontal aria-hidden />Send</button>
            </form>
          </div>
        </section>

        <aside className="orders" aria-labelledby="orders-title">
          <h2 id="orders-title">Your orders</h2>
          <ul>{orders.map((o) => <OrderCard key={o.id} order={o} />)}</ul>
        </aside>
      </main>
    </AppShell>
  );
}

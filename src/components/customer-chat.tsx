"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Customer, Message, Order, Receipt, TicketStatus } from "@/lib/types";
import { api, clock, day, errorText, Receipts, RequestError, Status, TopBar, usd } from "./shared";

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

  return (
    <div className="app">
      <TopBar view="chat">
        {account && (
          <>
            <span className="who">{account.customer.name}</span>
            <button className="button quiet" onClick={signOut}>Switch customer</button>
          </>
        )}
      </TopBar>
      {error && <p className="alert" role="alert">{error} <button className="link" onClick={refresh}>Retry</button></p>}
      {account === undefined && !error && <p className="loading" role="status">Loading your account…</p>}
      {account === null && <SignIn onDone={refresh} />}
      {account && <Workspace key={account.customer.id} account={account} refresh={refresh} />}
    </div>
  );
}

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
    <main className="gate">
      <h1>Choose a customer to chat as</h1>
      <p className="muted">These are fictional accounts with real rows in the database. The agent can only see and change the orders of whoever you pick.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      {!customers && !error && <p className="muted" role="status">Loading customers…</p>}
      <ul className="people">
        {customers?.map((c) => (
          <li key={c.email}>
            <button onClick={() => choose(c.email)} disabled={busy !== ""}>
              <strong>{c.name}</strong>
              <span className="muted">{c.email}</span>
              <span className="muted">{busy === c.email ? "Signing in…" : `${c.orders} orders, ${c.account_tier}`}</span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

function suggestions(orders: Order[]): string[] {
  const first = (test: (o: Order) => boolean) => orders.find(test);
  const inTransit = first((o) => o.status === "shipped");
  const unshipped = first((o) => o.status === "pending" || o.status === "processing");
  const delivered = first((o) => o.status === "delivered");
  return [
    inTransit && `Where is my ${inTransit.item_name.toLowerCase()} (${inTransit.id})?`,
    unshipped && `Please cancel ${unshipped.id}, I no longer need it`,
    delivered && `I'd like a refund for ${delivered.id}, it isn't working`,
    "Can I speak to a person?",
  ].filter((s): s is string => Boolean(s));
}

function Workspace({ account, refresh }: { account: Account; refresh: () => Promise<void> }) {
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

  return (
    <main className="workspace">
      <aside className="orders" aria-label="Your orders">
        <h2>Your orders</h2>
        <ul>
          {account.orders.map((o) => (
            <li key={o.id} className="order">
              <div className="row"><strong>{o.item_name}</strong><span>{usd(o.amount)}</span></div>
              <div className="row"><code>{o.id}</code><Status value={o.status} /></div>
              <p className="muted small">
                {o.status === "delivered" && o.delivery_date && `Delivered ${day(o.delivery_date)}`}
                {o.status !== "delivered" && o.status !== "cancelled" && o.delivery_date && `Expected ${day(o.delivery_date)}`}
                {o.refunded_amount > 0 && ` · ${usd(o.refunded_amount)} refunded`}
                {o.is_disputed && " · Disputed"}
              </p>
            </li>
          ))}
        </ul>
      </aside>

      <section className="chat" aria-label="Support chat">
        <div className="chat-head">
          <label className="conversation">
            <span className="sr-only">Conversation</span>
            <select value={ticketId ?? ""} disabled={sending} onChange={(e) => open(e.target.value || undefined)}>
              <option value="">New conversation</option>
              {account.tickets.map((t) => <option key={t.id} value={t.id}>{t.id}: {t.customer_request.slice(0, 50)}</option>)}
            </select>
          </label>
          {ticketId && <button className="button quiet" disabled={sending} onClick={() => open(undefined)}>Start new</button>}
        </div>

        <div className="messages" aria-live="polite">
          {messages.length === 0 && !ticketId && (
            <div className="empty">
              <h1>How can we help, {account.customer.name.split(" ")[0]}?</h1>
              <p className="muted">Ask about an order, or have one cancelled, refunded or sent to a new address.</p>
              <ul className="starters">
                {suggestions(account.orders).map((s) => <li key={s}><button onClick={() => send(s)}>{s}</button></li>)}
              </ul>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`message m-${m.role}`}>
              <p className="meta">{m.role === "customer" ? "You" : m.role === "agent" ? "Support agent" : "Support manager"} <time>{clock(m.created_at)}</time></p>
              <p className="bubble">{m.content}</p>
              <Receipts items={m.receipts} />
            </div>
          ))}
          {sending && <p className="working" role="status">Checking your account…</p>}
          <div ref={end} />
        </div>

        {error && <p className="alert" role="alert">{error}</p>}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
          <label className="sr-only" htmlFor="draft">Your message</label>
          <textarea id="draft" ref={input} rows={2} maxLength={2000} value={draft} placeholder="Write a message"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(draft); }
            }} />
          <button className="button primary" disabled={sending || !draft.trim()}>Send</button>
        </form>
      </section>
    </main>
  );
}

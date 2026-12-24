"use client";

import { useCallback, useEffect, useState } from "react";
import type { ActionName, Approval, LogEntry, Message, Priority, TicketStatus, TicketSummary } from "@/lib/types";
import { ago, api, clock, day, errorText, Receipts, RequestError, Status, TopBar, usd } from "./shared";

interface Overview { approvals: Approval[]; tickets: TicketSummary[] }
interface TicketDetail {
  ticket: { id: string; customer_name: string; customer_email: string; account_tier: string; agent_decision: string | null; status: TicketStatus; priority: Priority; handoff_summary: string | null };
  messages: Message[];
  logs: LogEntry[];
}

export function AdminView() {
  const [auth, setAuth] = useState<{ signedIn: boolean; hint?: string | null }>();
  const [error, setError] = useState("");
  const check = useCallback(() => {
    setError("");
    return api<{ signedIn: boolean; hint?: string | null }>("/api/admin/session").then(setAuth).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => void check(), [check]);

  return (
    <div className="app">
      <TopBar view="admin">
        {auth?.signedIn && <button className="button quiet" onClick={() => api("/api/admin/session", "DELETE").finally(check)}>Sign out</button>}
      </TopBar>
      {error && <p className="alert" role="alert">{error} <button className="link" onClick={check}>Retry</button></p>}
      {!auth && !error && <p className="loading" role="status">Loading…</p>}
      {auth && !auth.signedIn && <AdminSignIn hint={auth.hint} onDone={check} />}
      {auth?.signedIn && <Operations onSignedOut={check} />}
    </div>
  );
}

function AdminSignIn({ hint, onDone }: { hint?: string | null; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="gate">
      <h1>Manager sign-in</h1>
      <p className="muted">Approving a request here changes orders and refunds, so this view needs a password.</p>
      <form className="signin" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await api("/api/admin/session", "POST", { password });
          await onDone();
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}>
        <label htmlFor="password">Password</label>
        <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {hint && <p className="muted small">{hint}</p>}
        {error && <p className="alert" role="alert">{error}</p>}
        <button className="button primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </main>
  );
}

const filters: { value: TicketStatus | "all"; label: string }[] = [
  { value: "all", label: "All" }, { value: "pending_approval", label: "Needs approval" },
  { value: "escalated", label: "Escalated" }, { value: "resolved", label: "Resolved" },
];

function Operations({ onSignedOut }: { onSignedOut: () => void }) {
  const [data, setData] = useState<Overview>();
  const [selected, setSelected] = useState<string>();
  const [filter, setFilter] = useState<TicketStatus | "all">("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const next = await api<Overview>("/api/admin/overview");
      setData(next);
      setSelected((s) => s ?? next.approvals[0]?.ticket_id ?? next.tickets[0]?.id);
      setVersion((v) => v + 1);
      setError("");
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) onSignedOut();
      else setError(errorText(e));
    }
  }, [onSignedOut]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 6000);
    return () => clearInterval(timer);
  }, [refresh]);

  if (!data) return error ? <p className="alert" role="alert">{error}</p> : <p className="loading" role="status">Loading tickets…</p>;
  const count = (v: string) => (v === "all" ? data.tickets.length : data.tickets.filter((t) => t.status === v).length);
  const tickets = data.tickets.filter((t) => filter === "all" || t.status === filter);

  function show(id: string) {
    setSelected(id);
    // On narrow screens the detail panel sits below the list.
    requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 1000px)").matches) document.getElementById("detail")?.scrollIntoView();
    });
  }

  return (
    <main className="ops">
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="ops-main">
        <section aria-labelledby="queue-title">
          <h1 id="queue-title">Pending approvals <span className="count">{data.approvals.length}</span></h1>
          <p className="notice" role="status">{notice}</p>
          {data.approvals.length === 0 && <p className="blank">Nothing is waiting. Refunds and cancellations of $50 or more, disputed orders and repeated refund requests will appear here.</p>}
          {data.approvals.map((a) => (
            <ApprovalCard key={a.id} approval={a} onTrace={() => show(a.ticket_id)}
              onDecided={(text) => { setNotice(text); setSelected(a.ticket_id); void refresh(); }} />
          ))}
        </section>

        <section aria-labelledby="tickets-title">
          <div className="section-head">
            <h2 id="tickets-title">Tickets</h2>
            <div className="filters" role="group" aria-label="Filter tickets">
              {filters.map((f) => (
                <button key={f.value} aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>{f.label} {count(f.value)}</button>
              ))}
            </div>
          </div>
          {tickets.length === 0 && <p className="blank">No tickets with this status.</p>}
          <ul className="tickets">
            {tickets.map((t) => (
              <li key={t.id}>
                <button aria-current={selected === t.id ? "true" : undefined} onClick={() => show(t.id)}>
                  <span className="row"><span><code>{t.id}</code> {t.customer_name}</span><Status value={t.status} /></span>
                  <span className="request">{t.customer_request}</span>
                  <span className="row muted small">
                    <span>{t.agent_decision ?? "In progress"}{(t.priority === "high" || t.priority === "urgent") && ` · ${t.priority} priority`}</span>
                    <span>{ago(t.updated_at)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <aside id="detail" className="detail" aria-label="Ticket detail">
        {selected ? <Detail key={selected} id={selected} version={version} onChanged={refresh} /> : <p className="blank">Choose a ticket to see what the agent did.</p>}
      </aside>
    </main>
  );
}

const verbs: Record<ActionName, string> = { issue_refund: "refund", cancel_order: "cancellation", update_shipping_address: "address change" };

function ApprovalCard({ approval: a, onDecided, onTrace }: { approval: Approval; onDecided: (text: string) => void; onTrace: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const verb = verbs[a.action];

  async function decide(decision: "approve" | "reject") {
    setBusy(decision);
    setError("");
    try {
      const r = await api<{ status: string; result: string }>(`/api/admin/approvals/${a.id}`, "POST", { decision, note });
      onDecided(r.status === "approved" ? `Approved. ${r.result}.` : r.status === "rejected" ? `Rejected the ${verb} on ${a.order_id}. ${r.result}` : r.result);
    } catch (e) {
      setError(errorText(e));
      setBusy("");
    }
  }

  return (
    <article className="approval">
      <div className="row">
        <h3>{verb.replace(/^./, (c) => c.toUpperCase())} for {a.customer_name}{a.action === "issue_refund" && `: ${usd(Number(a.params.amount))}`}</h3>
        <span className="muted small">{ago(a.created_at)}</span>
      </div>
      <p>{a.agent_summary}</p>
      <ul className="risks">{a.risk_reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      <div className="call">
        <span className="muted small">Exact action that will run</span>
        <code>{a.action}({Object.entries(a.params).sort(([x], [y]) => Number(y === "order_id") - Number(x === "order_id")).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")})</code>
      </div>
      <p className="muted small">
        Order now: {a.order_status}, {usd(a.order_amount)} paid{a.refunded_amount > 0 && `, ${usd(a.refunded_amount)} already refunded`}.{" "}
        <button className="link" onClick={onTrace}>See the trace for {a.ticket_id}</button>
      </p>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="decide">
        <label className="sr-only" htmlFor={`note-${a.id}`}>Note to the customer</label>
        <input id={`note-${a.id}`} value={note} maxLength={500} placeholder="Note to the customer (optional)" onChange={(e) => setNote(e.target.value)} />
        <button className="button primary" disabled={busy !== ""} onClick={() => decide("approve")}>{busy === "approve" ? "Approving…" : `Approve ${verb}`}</button>
        <button className="button" disabled={busy !== ""} onClick={() => decide("reject")}>{busy === "reject" ? "Rejecting…" : "Reject"}</button>
      </div>
    </article>
  );
}

function Detail({ id, version, onChanged }: { id: string; version: number; onChanged: () => Promise<void> }) {
  const [data, setData] = useState<TicketDetail>();
  const [error, setError] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api<TicketDetail>(`/api/admin/tickets/${id}`)
      .then((d) => { if (live) { setData(d); setError(""); } })
      .catch((e) => { if (live) setError(errorText(e)); });
    return () => { live = false; };
  }, [id, version]);

  if (!data) return error ? <p className="alert" role="alert">{error}</p> : <p className="muted" role="status">Loading {id}…</p>;
  const { ticket, messages, logs } = data;

  return (
    <>
      <div className="row"><h2>{ticket.id}</h2><Status value={ticket.status} /></div>
      <p className="muted small">{ticket.customer_name}, {ticket.customer_email}, {ticket.account_tier} tier</p>

      {ticket.handoff_summary && (
        <div className="handoff">
          <h3>Handed to you</h3>
          <p>{ticket.handoff_summary}</p>
          {ticket.status === "escalated" && (
            <form onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await api(`/api/admin/tickets/${id}/resolve`, "POST", { reply });
                setReply("");
                await onChanged();
              } catch (err) {
                setError(errorText(err));
              } finally {
                setBusy(false);
              }
            }}>
              <label htmlFor="reply">Reply to the customer (optional)</label>
              <textarea id="reply" rows={2} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} />
              <button className="button" disabled={busy}>{busy ? "Saving…" : reply.trim() ? "Send reply and resolve" : "Mark as resolved"}</button>
            </form>
          )}
        </div>
      )}
      {error && <p className="alert" role="alert">{error}</p>}

      <h3>Agent trace</h3>
      {logs.length === 0 && <p className="muted">The agent replied without using a tool.</p>}
      <ol className="trace">
        {logs.map((l) => (
          <li key={l.id} className={`stop o-${l.outcome}`}>
            <div className="row">
              <span><code className="tool">{l.tool_name}</code>{l.actor !== "agent" && <span className="muted small"> by {l.actor}</span>}</span>
              <Status value={l.outcome} />
            </div>
            <p>{l.decision_reason}</p>
            <details>
              <summary>{day(l.created_at)}, {clock(l.created_at)} · input and result</summary>
              <pre>{JSON.stringify(l.input, null, 2)}</pre>
              <pre>{JSON.stringify(l.output, null, 2)}</pre>
            </details>
          </li>
        ))}
      </ol>

      <h3>Conversation</h3>
      <div className="transcript">
        {messages.map((m) => (
          <div key={m.id}>
            <p className="meta">{m.role === "customer" ? ticket.customer_name : m.role === "agent" ? "Agent" : "Manager"} <time>{clock(m.created_at)}</time></p>
            <p className="pre">{m.content}</p>
            <Receipts items={m.receipts} />
          </div>
        ))}
      </div>
    </>
  );
}

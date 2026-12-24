"use client";

import {
  Banknote, Check, CheckCheck, Flag, KeyRound, LogOut, MapPin, PackageX, Search, ShieldCheck, Timer, TriangleAlert, Undo2, Users, Wrench, X, Zap,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionName, Approval, LogEntry, Message, Priority, TicketStatus, TicketSummary } from "@/lib/types";
import { AgentMark, ago, api, AppShell, Avatar, clock, day, errorText, ManagerMark, Receipts, RequestError, Status, toneOf, usd, type Tone } from "./shared";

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
    <AppShell
      view="admin"
      foot={auth?.signedIn && (
        <div className="side-user">
          <ManagerMark />
          <span className="person"><strong>Manager</strong><span>Signed in</span></span>
          <button className="icon-button" onClick={() => api("/api/admin/session", "DELETE").finally(check)} aria-label="Sign out" title="Sign out"><LogOut aria-hidden /></button>
        </div>
      )}
    >
      {error && <p className="alert" role="alert">{error} <button className="link" onClick={check}>Retry</button></p>}
      {!auth && !error && <p className="loading" role="status">Loading…</p>}
      {auth && !auth.signedIn && <AdminSignIn hint={auth.hint} onDone={check} />}
      {auth?.signedIn && <Operations onSignedOut={check} />}
    </AppShell>
  );
}

function AdminSignIn({ hint, onDone }: { hint?: string | null; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="gate"><div className="gate-card">
      <span className="stamp big t-human"><ShieldCheck aria-hidden /></span>
      <h1>Manager sign-in</h1>
      <p className="muted">Approving a request here changes real orders and refunds, so this view needs a password.</p>
      {hint && <p className="hint"><KeyRound aria-hidden /><span>{hint}</span></p>}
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
        {error && <p className="alert" role="alert">{error}</p>}
        <button className="button primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </div></main>
  );
}

const filters: { value: TicketStatus | "all"; label: string }[] = [
  { value: "all", label: "All" }, { value: "pending_approval", label: "Needs approval" },
  { value: "escalated", label: "Escalated" }, { value: "resolved", label: "Resolved" },
];

function Kpi({ icon: Icon, tone, label, value, note }: { icon: LucideIcon; tone: Tone; label: string; value: string; note: string }) {
  return (
    <div className="kpi">
      <dt><span className={`stamp t-${tone}`}><Icon aria-hidden /></span>{label}</dt>
      <dd><strong>{value}</strong><span className="muted small">{note}</span></dd>
    </div>
  );
}

function Kpis({ approvals, tickets }: Overview) {
  const held = approvals.reduce((sum, a) => sum + (a.action === "issue_refund" ? Number(a.params.amount) : a.action === "cancel_order" ? a.order_amount : 0), 0);
  const escalated = tickets.filter((t) => t.status === "escalated");
  const urgent = escalated.filter((t) => t.priority === "high" || t.priority === "urgent").length;
  const alone = tickets.filter((t) => !t.needed_human).length;
  return (
    <dl className="kpis" aria-label="Right now">
      <Kpi icon={Timer} tone="human" label="Waiting for approval" value={String(approvals.length)} note={approvals[0] ? `Oldest asked ${ago(approvals[0].created_at)}` : "Queue is clear"} />
      <Kpi icon={Banknote} tone="human" label="Value on hold" value={usd(held)} note="Nothing moves until you decide" />
      <Kpi icon={Users} tone="hand" label="Handed to a person" value={String(escalated.length)} note={urgent ? `${urgent} high priority` : "None urgent"} />
      <Kpi icon={Zap} tone="agent" label="Handled by the agent alone" value={tickets.length ? `${Math.round((alone / tickets.length) * 100)}%` : "0%"} note={`${alone} of ${tickets.length} tickets`} />
    </dl>
  );
}

function Operations({ onSignedOut }: { onSignedOut: () => void }) {
  const [data, setData] = useState<Overview>();
  const [selected, setSelected] = useState<string>();
  const [filter, setFilter] = useState<TicketStatus | "all">("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const jump = useRef(false);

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
    // On narrow screens the detail panel sits below the list, so go to it once it has loaded.
    jump.current = window.matchMedia("(max-width: 1180px)").matches;
    if (id === selected) goToDetail();
    else setSelected(id);
  }

  function goToDetail() {
    if (jump.current) document.getElementById("detail")?.scrollIntoView();
    jump.current = false;
  }

  return (
    <main className="ops">
      <header className="page-head">
        <div><h1>Operations</h1><p className="muted">Decide the risky requests, pick up handoffs, and see exactly what the agent did.</p></div>
        <span className={`live${error ? " paused" : ""}`}><i aria-hidden />{error ? "Reconnecting" : "Live"}</span>
      </header>
      {error && <p className="alert" role="alert">{error}</p>}
      <Kpis {...data} />
      <div className="ops-grid">
        <div className="ops-main">
          <section aria-labelledby="queue-title">
            <h2 id="queue-title">Pending approvals</h2>
            <p className="notice" role="status">{notice}</p>
            {data.approvals.length === 0 && (
              <div className="blank"><CheckCheck aria-hidden /><p><strong>Nothing is waiting for you.</strong> Refunds and cancellations of $50 or more, disputed orders and repeated refund requests will appear here.</p></div>
            )}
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
                  <button key={f.value} aria-pressed={filter === f.value} onClick={() => setFilter(f.value)}>{f.label} <span>{count(f.value)}</span></button>
                ))}
              </div>
            </div>
            {tickets.length === 0 && <p className="blank">No tickets with this status.</p>}
            <ul className="tickets">
              {tickets.map((t) => (
                <li key={t.id}>
                  <button aria-current={selected === t.id ? "true" : undefined} onClick={() => show(t.id)}>
                    <Avatar name={t.customer_name} />
                    <span className="ticket-main">
                      <span className="ticket-who"><strong>{t.customer_name}</strong><code>{t.id}</code>
                        {(t.priority === "high" || t.priority === "urgent") && <span className="flag"><Flag aria-hidden />{t.priority === "high" ? "High" : "Urgent"} priority</span>}
                      </span>
                      <span className="request">{t.customer_request}</span>
                      <span className="muted small">{t.agent_decision ?? "In progress"}</span>
                    </span>
                    <span className="ticket-end"><Status value={t.status} /><span className="muted small">{ago(t.updated_at)}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <aside id="detail" className="detail" aria-label="Ticket detail">
          {selected ? <Detail key={selected} id={selected} version={version} onChanged={refresh} onReady={goToDetail} /> : <p className="muted">Choose a ticket to see what the agent did.</p>}
        </aside>
      </div>
    </main>
  );
}

const actions: Record<ActionName, { verb: string; icon: LucideIcon }> = {
  issue_refund: { verb: "refund", icon: Undo2 },
  cancel_order: { verb: "cancellation", icon: PackageX },
  update_shipping_address: { verb: "address change", icon: MapPin },
};

function ApprovalCard({ approval: a, onDecided, onTrace }: { approval: Approval; onDecided: (text: string) => void; onTrace: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const { verb, icon: Icon } = actions[a.action];
  const amount = a.action === "issue_refund" ? Number(a.params.amount) : a.action === "cancel_order" ? a.order_amount : null;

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
      <header>
        <span className="stamp t-human"><Icon aria-hidden /></span>
        <div>
          <h3>{verb.replace(/^./, (c) => c.toUpperCase())} for {a.customer_name}</h3>
          <p className="muted small">{a.item_name}, {a.order_id}, asked {ago(a.created_at)}</p>
        </div>
        {amount !== null && <strong className="approval-amount">{usd(amount)}</strong>}
      </header>
      <ul className="risks">{a.risk_reasons.map((r) => <li key={r}><TriangleAlert aria-hidden />{r}</li>)}</ul>
      <div><h4>Agent&apos;s summary</h4><p>{a.agent_summary}</p></div>
      <div>
        <h4>Exact action that will run</h4>
        <code className="call"><b>{a.action}</b>({Object.entries(a.params).sort(([x], [y]) => Number(y === "order_id") - Number(x === "order_id")).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")})</code>
      </div>
      <p className="muted small">
        Order now: {a.order_status}, {usd(a.order_amount)}{a.refunded_amount > 0 && `, ${usd(a.refunded_amount)} already refunded`}.{" "}
        <button className="link" onClick={onTrace}>See the trace for {a.ticket_id}</button>
      </p>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="decide">
        <label className="sr-only" htmlFor={`note-${a.id}`}>Note to the customer</label>
        <input id={`note-${a.id}`} value={note} maxLength={500} placeholder="Note to the customer (optional)" onChange={(e) => setNote(e.target.value)} />
        <button className="button primary" disabled={busy !== ""} onClick={() => decide("approve")}><Check aria-hidden />{busy === "approve" ? "Approving…" : `Approve ${verb}`}</button>
        <button className="button" disabled={busy !== ""} onClick={() => decide("reject")}><X aria-hidden />{busy === "reject" ? "Rejecting…" : "Reject"}</button>
      </div>
    </article>
  );
}

const toolIcons: Record<string, LucideIcon> = {
  lookup_order: Search, cancel_order: PackageX, issue_refund: Undo2, update_shipping_address: MapPin, escalate_to_human: Users, resolve_ticket: CheckCheck,
};

function Detail({ id, version, onChanged, onReady }: { id: string; version: number; onChanged: () => Promise<void>; onReady: () => void }) {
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

  const ready = data !== undefined;
  const announce = useRef(onReady);
  useEffect(() => { if (ready) announce.current(); }, [ready]);

  if (!data) return error ? <p className="alert" role="alert">{error}</p> : <p className="muted" role="status">Loading {id}…</p>;
  const { ticket, messages, logs } = data;

  return (
    <>
      <header className="detail-head">
        <Avatar name={ticket.customer_name} />
        <div><h2>{ticket.customer_name}</h2><p className="muted small">{ticket.id}, {ticket.account_tier} tier, {ticket.customer_email}</p></div>
        <Status value={ticket.status} />
      </header>

      {ticket.handoff_summary && (
        <div className="handoff">
          <h3><Users aria-hidden />Handed to you</h3>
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
              <button className="button" disabled={busy}><CheckCheck aria-hidden />{busy ? "Saving…" : reply.trim() ? "Send reply and resolve" : "Mark as resolved"}</button>
            </form>
          )}
        </div>
      )}
      {error && <p className="alert" role="alert">{error}</p>}

      <h3>Agent trace</h3>
      {logs.length === 0 && <p className="muted">The agent replied without using a tool.</p>}
      <ol className="trace">
        {logs.map((l) => {
          const Icon = toolIcons[l.tool_name] ?? Wrench;
          return (
            <li key={l.id} className="stop">
              <span className={`stamp t-${toneOf(l.outcome)}`}><Icon aria-hidden /></span>
              <div className="stop-body">
                <div className="row"><span><code className="tool">{l.tool_name}</code>{l.actor !== "agent" && <span className="muted small"> by {l.actor}</span>}</span><Status value={l.outcome} /></div>
                <p>{l.decision_reason}</p>
                <details>
                  <summary>{day(l.created_at)}, {clock(l.created_at)}: input and result</summary>
                  <pre>{JSON.stringify(l.input, null, 2)}</pre>
                  <pre>{JSON.stringify(l.output, null, 2)}</pre>
                </details>
              </div>
            </li>
          );
        })}
      </ol>

      <h3>Conversation</h3>
      <div className="transcript">
        {messages.map((m) => (
          <div key={m.id} className={`line m-${m.role}`}>
            {m.role === "customer" ? <Avatar name={ticket.customer_name} /> : m.role === "agent" ? <AgentMark /> : <ManagerMark />}
            <div>
              <p className="meta">{m.role === "customer" ? ticket.customer_name : m.role === "agent" ? "Agent" : "Manager"} <time>{clock(m.created_at)}</time></p>
              <p className="pre">{m.content}</p>
              <Receipts items={m.receipts} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

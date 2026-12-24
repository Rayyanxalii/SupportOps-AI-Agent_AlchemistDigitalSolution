"use client";

import {
  Ban, Check, CheckCheck, Clock, Headset, MessageCircle, Package, PackageCheck, PackageX, ShieldCheck, TriangleAlert, Truck, UserCheck, Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Receipt } from "@/lib/types";

export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(path === "/api/chat" ? 115_000 : 25_000),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") throw new RequestError(0, "This is taking too long. Try again in a moment.");
    throw new RequestError(0, "You appear to be offline. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, data?.error ?? "Something went wrong. Try again.");
  return data as T;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");
export const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const day = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export function ago(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} d ago`;
}

/**
 * Colour says who acted. Teal: the agent handled it. Coral: a person has to decide.
 * Plum: handed to a human. Slate: refused by policy. An icon and a label always go with it.
 */
export type Tone = "agent" | "human" | "hand" | "info" | "slate" | "bad";

const statuses: Record<string, { label: string; tone: Tone; icon: LucideIcon }> = {
  pending_approval: { label: "Needs approval", tone: "human", icon: Clock },
  open: { label: "Open", tone: "info", icon: MessageCircle },
  escalated: { label: "Escalated", tone: "hand", icon: Users },
  resolved: { label: "Resolved", tone: "agent", icon: CheckCheck },
  success: { label: "Done", tone: "agent", icon: Check },
  denied: { label: "Refused", tone: "slate", icon: Ban },
  error: { label: "Error", tone: "bad", icon: TriangleAlert },
  pending: { label: "Pending", tone: "slate", icon: Clock },
  processing: { label: "Processing", tone: "info", icon: Package },
  shipped: { label: "Shipped", tone: "info", icon: Truck },
  delivered: { label: "Delivered", tone: "agent", icon: PackageCheck },
  cancelled: { label: "Cancelled", tone: "slate", icon: PackageX },
};

export const toneOf = (value: string): Tone => statuses[value]?.tone ?? "slate";

export function Status({ value }: { value: string }) {
  const { label, tone, icon: Icon } = statuses[value] ?? { label: value, tone: "slate", icon: Clock };
  return <span className={`chip t-${tone}`}><Icon aria-hidden />{label}</span>;
}

const receiptLooks: Record<Receipt["kind"], { tone: Tone; icon: LucideIcon }> = {
  success: { tone: "agent", icon: Check },
  pending: { tone: "human", icon: Clock },
  refused: { tone: "slate", icon: Ban },
  escalated: { tone: "hand", icon: Users },
};

export function Receipts({ items }: { items: Receipt[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="receipts" aria-label="Recorded in our system">
      {items.map((r) => {
        const { tone, icon: Icon } = receiptLooks[r.kind];
        return <li key={r.text} className={`receipt t-${tone}`}><Icon aria-hidden />{r.text}</li>;
      })}
    </ul>
  );
}

/** Decorative: the name always appears next to it. */
export function Avatar({ name }: { name: string }) {
  const initials = name.split(" ").map((part) => part[0]).slice(0, 2).join("");
  const tint = [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 4;
  return <span className={`avatar tint-${tint}`} aria-hidden>{initials}</span>;
}

export function AgentMark() {
  return <span className="avatar is-agent" aria-hidden><Headset /></span>;
}

export function ManagerMark() {
  return <span className="avatar is-manager" aria-hidden><UserCheck /></span>;
}

function SystemStatus() {
  const [health, setHealth] = useState<{ database: boolean; llmConfigured: boolean } | null>();
  useEffect(() => {
    let live = true;
    // Read directly: the endpoint answers with a body even when it reports a problem.
    const check = () => fetch("/api/health").then((r) => r.json()).then((h) => { if (live) setHealth(h); }).catch(() => { if (live) setHealth(null); });
    void check();
    const timer = setInterval(() => { if (!document.hidden) void check(); }, 60_000);
    return () => { live = false; clearInterval(timer); };
  }, []);
  const rows = [
    ["Order database", health?.database, "Connected", "Offline"],
    ["AI agent", health?.llmConfigured, "Ready", "Not set up"],
  ] as const;
  return (
    <dl className="system" aria-label="System status">
      {rows.map(([name, on, yes, no]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className={health === undefined ? "" : on ? "on" : "off"}>{health === undefined ? "Checking" : on ? yes : no}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AppShell({ view, side, foot, children }: { view: "chat" | "admin"; side?: React.ReactNode; foot?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="side">
        <div className="brand"><span className="brand-mark"><Headset aria-hidden /></span><span className="brand-name">SupportOps</span></div>
        <nav aria-label="Views">
          <Link href="/" aria-current={view === "chat" ? "page" : undefined}><MessageCircle aria-hidden />Customer chat</Link>
          <Link href="/admin" aria-current={view === "admin" ? "page" : undefined}><ShieldCheck aria-hidden />Operations</Link>
        </nav>
        <div className="side-slot">{side}</div>
        <SystemStatus />
        {foot}
      </header>
      <div className="stage">{children}</div>
    </div>
  );
}

"use client";

import Link from "next/link";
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
    });
  } catch {
    throw new RequestError(0, "You appear to be offline. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, data?.error ?? "Something went wrong. Try again.");
  return data as T;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Try again.");
export const usd = (n: number) => `$${n.toFixed(2)}`;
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

const labels: Record<string, string> = {
  pending_approval: "Needs approval", open: "Open", escalated: "Escalated", resolved: "Resolved",
  success: "Done", denied: "Refused", error: "Error",
  pending: "Pending", processing: "Processing", shipped: "Shipped", delivered: "Delivered", cancelled: "Cancelled",
};
export function Status({ value }: { value: string }) {
  return <span className={`status s-${value}`}>{labels[value] ?? value}</span>;
}

export function Receipts({ items }: { items: Receipt[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="receipts" aria-label="Recorded in our system">
      {items.map((r) => (
        <li key={r.text} className={`receipt r-${r.kind}`}>{r.text}</li>
      ))}
    </ul>
  );
}

export function TopBar({ view, children }: { view: "chat" | "admin"; children?: React.ReactNode }) {
  return (
    <header className="topbar">
      <span className="brand">SupportOps</span>
      <nav aria-label="Views">
        <Link href="/" aria-current={view === "chat" ? "page" : undefined}>Customer chat</Link>
        <Link href="/admin" aria-current={view === "admin" ? "page" : undefined}>Operations</Link>
      </nav>
      <div className="topbar-end">{children}</div>
    </header>
  );
}

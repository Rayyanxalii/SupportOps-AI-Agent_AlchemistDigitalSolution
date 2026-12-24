import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "./db";
import { ApiError } from "./http";
import type { Customer } from "./types";

const HOURS = 12;
type Role = "customer" | "admin";
const cookieName = (role: Role) => `supportops_${role}`;

function sign(payload: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters");
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** Constant-time comparison for strings of any length. */
export function safeEqual(a: string, b: string) {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
}

export async function startSession(role: Role, subject: string) {
  const payload = Buffer.from(JSON.stringify({ role, subject, exp: Date.now() + HOURS * 3_600_000 })).toString("base64url");
  (await cookies()).set(cookieName(role), `${payload}.${sign(payload)}`, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: HOURS * 3600,
  });
}

export async function endSession(role: Role) {
  (await cookies()).delete(cookieName(role));
}

async function readSession(role: Role): Promise<string | null> {
  const [payload, signature] = ((await cookies()).get(cookieName(role))?.value ?? "").split(".");
  if (!payload || !signature || !safeEqual(signature, sign(payload))) return null;
  const data = JSON.parse(Buffer.from(payload, "base64url").toString());
  return data.role === role && data.exp > Date.now() ? data.subject : null;
}

export async function requireCustomer(): Promise<Customer> {
  const id = await readSession("customer");
  const [customer] = id ? await db()<Customer[]>`select id, name, email, account_tier from customers where id = ${id}` : [];
  if (!customer) throw new ApiError(401, "Sign in to continue.");
  return customer;
}

export async function requireAdmin() {
  if (!(await readSession("admin"))) throw new ApiError(401, "Sign in as a manager to continue.");
}

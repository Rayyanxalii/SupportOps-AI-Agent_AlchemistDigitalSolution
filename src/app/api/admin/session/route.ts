import { z } from "zod";
import { ApiError, readJson, route } from "@/lib/http";
import { endSession, requireAdmin, safeEqual, startSession } from "@/lib/session";

const body = z.object({ password: z.string("Enter the password.").min(1, "Enter the password.").max(200) });

// Slows down guessing. Held per server instance, which is enough for a single-instance deployment.
const failures: number[] = [];

export const POST = route(async (request: Request) => {
  const { password } = await readJson(request, body);
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) throw new ApiError(503, "Set ADMIN_PASSWORD on the server to enable the admin view.");
  while (failures.length && failures[0] < Date.now() - 60_000) failures.shift();
  if (failures.length >= 10) throw new ApiError(429, "Too many attempts. Wait a minute and try again.");
  if (!safeEqual(password, expected)) {
    failures.push(Date.now());
    throw new ApiError(401, "That password is not right.");
  }
  await startSession("admin", "manager");
  return Response.json({ ok: true });
});

export const GET = route(async () => {
  try {
    await requireAdmin();
    return Response.json({ signedIn: true });
  } catch (error) {
    if (error instanceof ApiError) return Response.json({ signedIn: false, hint: process.env.ADMIN_LOGIN_HINT || null });
    throw error;
  }
});

export const DELETE = route(async () => {
  await endSession("admin");
  return Response.json({ ok: true });
});

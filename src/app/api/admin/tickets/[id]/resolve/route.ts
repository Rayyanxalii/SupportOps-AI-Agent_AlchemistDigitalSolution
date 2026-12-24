import { z } from "zod";
import { resolveTicket } from "@/lib/approvals";
import { readJson, route, ticketIdSchema } from "@/lib/http";
import { requireAdmin } from "@/lib/session";

const body = z.object({ reply: z.string().trim().max(2000, "Keep replies under 2,000 characters.").default("") });

export const POST = route(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireAdmin();
  const id = ticketIdSchema.parse((await ctx.params).id);
  const { reply } = await readJson(request, body);
  await resolveTicket(id, reply);
  return Response.json({ ok: true });
});

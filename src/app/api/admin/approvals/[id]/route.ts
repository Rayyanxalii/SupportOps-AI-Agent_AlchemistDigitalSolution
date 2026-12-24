import { z } from "zod";
import { decideApproval } from "@/lib/approvals";
import { readJson, route } from "@/lib/http";
import { requireAdmin } from "@/lib/session";

const body = z.object({
  decision: z.enum(["approve", "reject"], "Choose approve or reject."),
  note: z.string().trim().max(500, "Keep notes under 500 characters.").default(""),
});

export const POST = route(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireAdmin();
  const id = z.uuid("That approval ID is not valid.").parse((await ctx.params).id);
  const { decision, note } = await readJson(request, body);
  return Response.json(await decideApproval(id, decision, note));
});

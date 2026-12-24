import { db } from "@/lib/db";
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Fictional seeded customers, listed so reviewers can pick one. Remove with real sign-in. */
export const GET = route(async () => {
  const customers = await db()`
    select c.name, c.email, c.account_tier, count(o.id)::int as orders
    from customers c left join orders o on o.customer_id = c.id group by c.id order by c.id limit 20`;
  return Response.json({ customers });
});

import { orderColumns } from "@/lib/actions";
import { db } from "@/lib/db";
import { route } from "@/lib/http";
import { requireCustomer } from "@/lib/session";

export const GET = route(async () => {
  const customer = await requireCustomer();
  const sql = db();
  const [orders, tickets] = await Promise.all([
    sql`select ${orderColumns(sql)} from orders where customer_id = ${customer.id} order by orders.placed_at desc`,
    sql`select id, customer_request, status, updated_at from tickets where customer_id = ${customer.id} order by updated_at desc limit 10`,
  ]);
  return Response.json({ customer, orders, tickets });
});

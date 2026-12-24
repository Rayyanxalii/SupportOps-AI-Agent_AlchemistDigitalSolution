import type { Metadata } from "next";
import { AdminView } from "@/components/admin-view";

export const metadata: Metadata = { title: "Operations | SupportOps Agent" };

export default function Page() {
  return <AdminView />;
}

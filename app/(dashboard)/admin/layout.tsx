import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/auth/session";

/**
 * Instance administration (ADM-009, ADM-011): admins only; every action re-checks the role. The pages are panel items:
 * Two subjects (rule 15), each a configuration page with tabs (rules 13 and 14): Users (with each user's page) and Branding.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  return children;
}

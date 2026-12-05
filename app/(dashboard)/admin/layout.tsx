import type { ReactNode } from "react";
import { requireAdmin } from "@/lib/auth/session";

/**
 * Instance administration (ADM-009, ADM-011): admins only; every action re-checks the role. The pages are panel items:
 * Overview and Users lay out their own body; Branding, Theme, Emails and Platform are configuration pages (rule 13).
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin();
  return children;
}

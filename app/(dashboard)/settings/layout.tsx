import type { ReactNode } from "react";
import { SettingsRoleProvider } from "@/features/settings/components/settings-frame";
import { requireUser } from "@/lib/auth/session";

/**
 * Settings (the sidebar's pinned A3): everyone's own sections, and for instance administrators the
 * Organization group, which was Administration before 0.14. Its pages re-check the role themselves.
 */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return <SettingsRoleProvider isAdmin={user.role === "admin"}>{children}</SettingsRoleProvider>;
}

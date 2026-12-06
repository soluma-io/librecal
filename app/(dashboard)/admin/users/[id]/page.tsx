import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { UserPage } from "@/features/admin-users/components/user-page";
import { getAdminUser } from "@/features/admin-users/server/service";
import { requireAdmin } from "@/lib/auth/session";

export async function generateMetadata({ params }: PageProps<"/admin/users/[id]">): Promise<Metadata> {
  const [user, t] = await Promise.all([getAdminUser(getDb(), (await params).id), getTranslations("admin.meta")]);
  return { title: user?.name ?? t("user") };
}

/** One account (rule 14). A deleted or unknown account goes back to the list. */
export default async function UserAdminPage({ params }: PageProps<"/admin/users/[id]">) {
  const admin = await requireAdmin();
  const { id } = await params;
  const user = await getAdminUser(getDb(), id);
  if (!user) redirect("/admin/users");
  const date = new Intl.DateTimeFormat(await getLocale(), { dateStyle: "medium", timeZone: "UTC" });
  return (
    <UserPage
      self={user.id === admin.id}
      user={{
        id: user.id,
        name: user.name,
        email: user.email,
        username: user.username,
        image: user.image,
        role: user.role,
        disabled: user.disabledAt !== null,
        emailVerified: user.emailVerified,
        twoFactorEnabled: user.twoFactorEnabled,
        joined: date.format(user.createdAt),
        lastActive: user.lastSeenAt ? date.format(user.lastSeenAt) : null,
      }}
    />
  );
}

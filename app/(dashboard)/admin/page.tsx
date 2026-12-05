import type { Metadata } from "next";
import Link from "next/link";
import { Banner } from "@/components/banner";
import { PAGE_CLASS, PageHeader } from "@/components/page-header";
import { StatTile } from "@/components/stat-tile";
import { getDb } from "@/db/client";
import { userCounts } from "@/features/admin-users/server/service";
import { effectiveSignupMode } from "@/features/auth/server/queries";
import { loadInstanceSettings } from "@/features/instance/server/service";
import { getEnv, UPSTREAM_SOURCE_URL } from "@/lib/env";

export const metadata: Metadata = { title: "Administration" };

const MODE_LABELS = { open: "Open to everyone", invite_only: "Invite only", disabled: "Closed" } as const;

/** Text is 13 px throughout the app: the tile keeps its weight, not the primitive's 20 px size. */
function Stat({ label, value, href }: { label: string; value: string | number; href: string }) {
  return (
    <Link href={href} className="rounded-lg transition-colors hover:bg-muted/40">
      <StatTile label={label} value={<span className="text-sm">{value}</span>} className="h-full" />
    </Link>
  );
}

export default async function AdminOverviewPage() {
  const db = getDb();
  const env = getEnv();
  const [counts, settings, mode] = await Promise.all([userCounts(db), loadInstanceSettings(db), effectiveSignupMode(db, env)]);
  return (
    <div className={PAGE_CLASS}>
      <PageHeader icon="overview" title="Overview" status={`Instance settings for ${settings.appName}`} />
      {settings.hideSourceLink && env.SOURCE_URL === UPSTREAM_SOURCE_URL && (
        <Banner tone="warning" title="The footer source link is hidden">
          SOURCE_URL points to the upstream repository. If you run a modified version, point SOURCE_URL to your fork so /about offers
          the right code (AGPL-3.0 §13).
        </Banner>
      )}
      <div className="grid gap-3 medium:grid-cols-2 wide:grid-cols-4">
        <Stat label="Accounts" value={counts.total} href="/admin/users" />
        <Stat label="Active administrators" value={counts.admins} href="/admin/users?role=admin&status=active" />
        <Stat label="Disabled accounts" value={counts.disabled} href="/admin/users?status=disabled" />
        <Stat label="Sign-ups" value={MODE_LABELS[mode]} href="/admin/platform" />
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ConfigChips, ConfigCell, ConfigSearch, ConfigTable, ConfigTableRow, Initials } from "@/components/config-list";
import { ConfigSection } from "@/components/config-page";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { UserFilters } from "@/features/admin-users/components/user-filters";
import { UsersPage } from "@/features/admin-users/components/users-page";
import { countWithoutTwoFactor, listUsers, signupsSince, type UserFilter, USERS_PAGE_SIZE, userCounts } from "@/features/admin-users/server/service";
import { enabledSocialProviders } from "@/features/auth/server/queries";
import { loadInstanceSettings } from "@/features/instance/server/service";
import { listTimeZones } from "@/features/settings/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";

export const metadata: Metadata = { title: "Users" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

function parseFilter(params: Record<string, string | string[] | undefined>): UserFilter {
  const role = one(params.role);
  const status = one(params.status);
  const page = Number(one(params.page));
  return {
    query: one(params.q)?.slice(0, 100) || undefined,
    role: role === "admin" || role === "user" ? role : undefined,
    status: status === "active" || status === "disabled" ? status : undefined,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Account, Role, Status, Joined, Last active, the chevron; a phone keeps Account, Status and the chevron. */
const GRID = "grid-cols-[minmax(0,1fr)_72px_16px] medium:grid-cols-[minmax(0,2fr)_100px_90px_100px_100px_16px]";
const WIDE = "max-medium:hidden";

const sameYear = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const otherYear = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });
const day = (d: Date, now: Date) => (d.getUTCFullYear() === now.getUTCFullYear() ? sameYear : otherYear).format(d);

/**
 * Administration / Users (rules 14 and 15). Tab Users: search, Filter (role, status) and chips
 * with the counts the Overview once showed; a row opens the account's page, except your own.
 * Tab Sign-ups: who can create an account, the sign-in buttons, new account defaults.
 * Tab Security: whether every member must set up two-factor sign-in.
 */
export default async function UsersAdminPage({ searchParams }: PageProps<"/admin/users">) {
  const admin = await requireAdmin();
  const filter = parseFilter(await searchParams);
  const db = getDb();
  const env = getEnv();
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [{ rows, total }, counts, settings, signupsThisMonth, withoutTwoFactor] = await Promise.all([
    listUsers(db, filter),
    userCounts(db),
    loadInstanceSettings(db),
    signupsSince(db, monthStart),
    countWithoutTwoFactor(db),
  ]);
  const page = filter.page ?? 1;
  const pages = Math.max(1, Math.ceil(total / USERS_PAGE_SIZE));
  const href = (f: UserFilter) => {
    const qs = new URLSearchParams({
      ...(f.query && { q: f.query }),
      ...(f.role && { role: f.role }),
      ...(f.status && { status: f.status }),
      ...(f.page && f.page > 1 && { page: String(f.page) }),
    }).toString();
    return qs ? `/admin/users?${qs}` : "/admin/users";
  };
  const from = total === 0 ? 0 : (page - 1) * USERS_PAGE_SIZE + 1;
  const filtered = Boolean(filter.query || filter.role || filter.status);
  const query: UserFilter = { query: filter.query };

  const list = (
    <ConfigSection id="accounts-heading" title="Accounts" description="Everyone who can sign in here. A row opens the account's page.">
      <ConfigSearch label="Search accounts" placeholder="Search a name, email or username…" defaultValue={filter.query} hidden={{ role: filter.role, status: filter.status }}>
        <UserFilters role={filter.role} status={filter.status} />
      </ConfigSearch>
      <ConfigChips
        label="Quick filters"
        chips={[
          { label: "All", count: counts.total, href: href(query), current: !filter.role && !filter.status },
          { label: "Administrators", count: counts.admins, href: href({ ...query, role: "admin", status: "active" }), current: filter.role === "admin" && filter.status === "active" },
          { label: "Disabled", count: counts.disabled, href: href({ ...query, status: "disabled" }), current: !filter.role && filter.status === "disabled" },
        ]}
      />
      <ConfigTable
        label="Accounts"
        grid={GRID}
        columns={[{ label: "Account" }, { label: "Role", className: WIDE }, { label: "Status" }, { label: "Joined", className: WIDE }, { label: "Last active", className: WIDE }, { label: "" }]}
        empty={rows.length ? undefined : filtered ? "No accounts match your search." : "No accounts yet."}
      >
        {rows.map((row) => {
          const self = row.id === admin.id;
          const status = row.disabledAt ? "Disabled" : row.emailVerified ? "Active" : "Unverified";
          return (
            <ConfigTableRow
              key={row.id}
              grid={GRID}
              href={self ? undefined : `/admin/users/${row.id}`}
              label={`Open ${row.name}`}
              data-testid={`user-row-${row.email}`}
            >
              <span role="cell" className="flex min-w-0 items-center gap-2">
                <Initials name={row.name} />
                <span className="min-w-0 truncate" title={`${row.name} ${row.email}`}>
                  {row.name}
                  {self && <span className="text-muted-foreground"> (you)</span>} <span className="text-muted-foreground">{row.email}</span>
                </span>
              </span>
              <ConfigCell className={WIDE}>{row.role === "admin" ? "Administrator" : "Member"}</ConfigCell>
              <ConfigCell className={row.disabledAt ? "text-destructive" : "text-muted-foreground"}>{status}</ConfigCell>
              <ConfigCell className={`${WIDE} tabular-nums text-muted-foreground`}>{day(row.createdAt, now)}</ConfigCell>
              <ConfigCell className={`${WIDE} tabular-nums text-muted-foreground`}>{row.lastSeenAt ? day(row.lastSeenAt, now) : "Never"}</ConfigCell>
            </ConfigTableRow>
          );
        })}
      </ConfigTable>
      {total > 0 && (
        <nav aria-label="Pages" className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          <span>
            {from} to {Math.min(page * USERS_PAGE_SIZE, total)} of {total}
          </span>
          {page > 1 && (
            <Button asChild variant="outline" size="bar">
              <Link href={href({ ...filter, page: page - 1 })}>Previous</Link>
            </Button>
          )}
          {page < pages && (
            <Button asChild variant="outline" size="bar">
              <Link href={href({ ...filter, page: page + 1 })}>Next</Link>
            </Button>
          )}
        </nav>
      )}
    </ConfigSection>
  );

  return (
    <UsersPage
      list={list}
      signups={{ settings, envSignupMode: env.SIGNUP_MODE, providers: enabledSocialProviders(env), timeZones: listTimeZones(), serverDefaultLocale: env.DEFAULT_LOCALE ?? "en", signupsThisMonth }}
      security={{ requireTwoFactor: settings.requireTwoFactor, withoutTwoFactor, oidcOnly: env.OIDC_ONLY }}
    />
  );
}

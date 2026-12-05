import type { Metadata } from "next";
import Link from "next/link";
import { PAGE_CLASS, PageHeader } from "@/components/page-header";
import { ViewRow } from "@/components/shell/view-row";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { UserActions } from "@/features/admin-users/components/user-actions";
import { UserFilters } from "@/features/admin-users/components/user-filters";
import { listUsers, type UserFilter, USERS_PAGE_SIZE, userCounts } from "@/features/admin-users/server/service";
import { cn } from "@/lib/cn";
import { requireAdmin } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Users" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

function parseFilter(params: Record<string, string | string[] | undefined>): UserFilter {
  const role = one(params.role);
  const status = one(params.status);
  const page = Number(one(params.page));
  return {
    query: one(params.q)?.slice(0, 100),
    role: role === "admin" || role === "user" ? role : undefined,
    status: status === "active" || status === "disabled" ? status : undefined,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Name over email, role, status, joined, last active, ⋮; phones keep name, status and ⋮. */
const ROW_CLASS = "grid items-center gap-3 border-b border-border px-2 grid-cols-[minmax(0,1fr)_auto_28px] medium:grid-cols-[minmax(0,1fr)_140px_120px_120px_140px_28px]";
const HEAD_CLASS = "flex h-8 items-center text-xs font-medium text-muted-foreground";

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const admin = await requireAdmin();
  const filter = parseFilter(await searchParams);
  const [{ rows, total }, counts] = await Promise.all([listUsers(getDb(), filter), userCounts(getDb())]);
  const page = filter.page ?? 1;
  const pages = Math.max(1, Math.ceil(total / USERS_PAGE_SIZE));
  const pageHref = (p: number) => {
    const qs = new URLSearchParams({ ...(filter.query && { q: filter.query }), ...(filter.role && { role: filter.role }), ...(filter.status && { status: filter.status }), page: String(p) });
    return `/admin/users?${qs}`;
  };
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const from = total === 0 ? 0 : (page - 1) * USERS_PAGE_SIZE + 1;

  return (
    <div className={PAGE_CLASS}>
      <PageHeader
        icon="users"
        title="Users"
        status={`${plural(counts.total, "account", "accounts")}, ${plural(counts.admins, "administrator", "administrators")}, ${counts.disabled} disabled`}
      />
      <ViewRow>
        <UserFilters query={filter.query} role={filter.role} status={filter.status} />
      </ViewRow>
      <div role="table" aria-label="Accounts">
        <div role="row" className={ROW_CLASS}>
          <span role="columnheader" className={HEAD_CLASS}>Account</span>
          <span role="columnheader" className={cn(HEAD_CLASS, "max-medium:hidden")}>Role</span>
          <span role="columnheader" className={HEAD_CLASS}>Status</span>
          <span role="columnheader" className={cn(HEAD_CLASS, "max-medium:hidden")}>Joined</span>
          <span role="columnheader" className={cn(HEAD_CLASS, "max-medium:hidden")}>Last active</span>
          <span role="columnheader" className={cn(HEAD_CLASS, "sr-only")}>Actions</span>
        </div>
        {rows.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No accounts match.</p>}
        {rows.map((row) => (
          <div role="row" key={row.id} data-testid={`user-row-${row.email}`} className={cn(ROW_CLASS, "min-h-12")}>
            <span role="cell" className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{row.name}</span>
              <span className="truncate text-xs text-muted-foreground">{row.email}</span>
            </span>
            <span role="cell" className="max-medium:hidden">
              {row.role === "admin" ? <Badge variant="chip">Administrator</Badge> : <span className="text-muted-foreground">Member</span>}
            </span>
            <span role="cell">
              {row.disabledAt ? (
                <Badge variant="attention">Disabled</Badge>
              ) : row.emailVerified ? (
                "Active"
              ) : (
                <span className="text-muted-foreground">Unverified</span>
              )}
            </span>
            <span role="cell" className="tabular-nums max-medium:hidden">{dateFormat.format(row.createdAt)}</span>
            <span role="cell" className="tabular-nums max-medium:hidden">{row.lastSeenAt ? dateFormat.format(row.lastSeenAt) : "—"}</span>
            <span role="cell" className="flex justify-end">
              <UserActions
                isSelf={row.id === admin.id}
                target={{ id: row.id, name: row.name, email: row.email, role: row.role, disabled: row.disabledAt !== null }}
              />
            </span>
          </div>
        ))}
      </div>
      {total > 0 && (
        <nav aria-label="Pages" className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
          <span>
            {from} to {Math.min(page * USERS_PAGE_SIZE, total)} of {total}
          </span>
          {page > 1 && (
            <Button asChild variant="outline" size="bar">
              <Link href={pageHref(page - 1)}>Previous</Link>
            </Button>
          )}
          {page < pages && (
            <Button asChild variant="outline" size="bar">
              <Link href={pageHref(page + 1)}>Next</Link>
            </Button>
          )}
        </nav>
      )}
    </div>
  );
}

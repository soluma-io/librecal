"use client";

import { Code2, Copy, ExternalLink, Pencil } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useOptimistic, useState, useTransition } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { ViewRow } from "@/components/shell/view-row";
import { Badge } from "@/components/ui/badge";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import type { ActionState } from "@/lib/actions";
import { cn } from "@/lib/cn";
import { initials, plural, ROLE_LABELS } from "../overview";
import { SCHEDULING_LABELS, type SchedulingType } from "../schemas";
import type { TeamCard } from "../server/overview";

/** A team's logo: its own image when it has one, otherwise its initials. Decorative, so no text of its own. */
export function TeamLogo({ name, logoUrl, className }: { name: string; logoUrl: string | null; className?: string }) {
  const base = cn("flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md", className);
  if (logoUrl)
    // A team's own https logo URL (validated on save); next/image would need every host allow-listed.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" className={cn(base, "object-cover")} referrerPolicy="no-referrer" />;
  return (
    <span aria-hidden className={cn(base, "bg-muted text-xs font-medium text-muted-foreground")}>
      {initials(name)}
    </span>
  );
}

/** The role, as the quiet chip every status uses. */
export function RolePill({ role }: { role: TeamCard["role"] }) {
  return <Badge variant="chip">{ROLE_LABELS[role]}</Badge>;
}

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard access denied (insecure context or permissions): nothing to confirm.
  }
};

/** The index's columns: team, role, members, event types, this week, ⋮. */
const TEAM_ROW = "grid items-center gap-x-3 px-2 grid-cols-[minmax(0,1fr)_auto_28px] medium:grid-cols-[minmax(0,1fr)_90px_100px_110px_90px_28px]";

/** One team of the index: a row that opens the team, its ⋮ the rest. */
function TeamRow({ team, appUrl }: { team: TeamCard; appUrl: string }) {
  return (
    <li className={cn(TEAM_ROW, "min-h-14 gap-y-1 border-b border-border py-2 medium:gap-y-0 medium:py-0")}>
      <Link href={`/teams/${team.id}`} className="flex min-w-0 items-center gap-3 hover:underline">
        <TeamLogo name={team.name} logoUrl={team.logoUrl} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{team.name}</span>
          <span className="truncate font-mono text-xs text-muted-foreground">/team/{team.slug}</span>
        </span>
      </Link>
      <span className="col-start-2 row-start-1 medium:col-start-auto medium:row-start-auto">
        <RolePill role={team.role} />
      </span>
      <span className="col-span-3 row-start-2 flex gap-x-3 text-xs text-muted-foreground medium:contents medium:text-sm medium:text-foreground">
        <span>{plural(team.memberNames.length, "member")}</span>
        <span>{plural(team.eventTypes, "event type")}</span>
        <span className="tabular-nums">{team.weekBookings} this week</span>
      </span>
      <span className="col-start-3 row-start-1 medium:col-start-auto medium:row-start-auto">
        <RowMenu label={team.name}>
          <DropdownMenuItem asChild>
            <Link href={`/teams/${team.id}`}>Open team</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/teams/${team.id}/availability`}>Availability</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => copyText(`${appUrl}/team/${team.slug}`)}>
            <Copy aria-hidden />
            Copy public link
          </DropdownMenuItem>
        </RowMenu>
      </span>
    </li>
  );
}

/** The teams the viewer is in, as bare rows with their numbers. */
export function TeamRows({ teams, appUrl }: { teams: TeamCard[]; appUrl: string }) {
  return (
    <section aria-label="Your teams">
      <div aria-hidden className={cn(TEAM_ROW, "hidden h-8 border-b border-border text-xs font-medium text-muted-foreground medium:grid")}>
        <span>Team</span>
        <span>Role</span>
        <span>Members</span>
        <span>Event types</span>
        <span>This week</span>
        <span />
      </div>
      <ul>
        {teams.map((t) => (
          <TeamRow key={t.id} team={t} appUrl={appUrl} />
        ))}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ the team's Event types tab

export type TeamTypeRow = {
  id: string;
  title: string;
  slug: string;
  enabled: boolean;
  schedulingType: SchedulingType;
  /** "All team members", "3 hosts, weighted", or "1 host" (private teams: only the viewer's own row). */
  hostsLine: string;
  noHosts: boolean;
  embeddable: boolean;
};

const TYPE_ROW = "grid items-center gap-x-3 px-2 grid-cols-[minmax(0,1fr)_auto_28px] medium:grid-cols-[minmax(0,1fr)_130px_160px_60px_28px]";

function TeamTypeSwitch({
  teamId,
  row,
  toggle,
  onError,
}: {
  teamId: string;
  row: TeamTypeRow;
  toggle: (teamId: string, id: string, enabled: boolean) => Promise<ActionState>;
  onError: (message: string | null) => void;
}) {
  const [optimistic, setOptimistic] = useOptimistic(row.enabled);
  const [pending, startTransition] = useTransition();
  return (
    <span className="flex h-7 items-center">
      <Switch
        checked={optimistic}
        disabled={pending}
        aria-label={`${row.title} can be booked`}
        onCheckedChange={(checked) =>
          startTransition(async () => {
            setOptimistic(checked);
            const state = await toggle(teamId, row.id, checked);
            onError(state.status === "error" ? state.message ?? "Couldn't change that." : null);
          })
        }
      />
    </span>
  );
}

/** The team's event types: name and link, kind, hosts, the on switch, ⋮. Members see the state, admins flip it. */
export function TeamTypeRows({
  teamId,
  teamSlug,
  appUrl,
  rows,
  canManage,
  toggle,
  embedBase,
}: {
  teamId: string;
  teamSlug: string;
  appUrl: string;
  rows: TeamTypeRow[];
  canManage: boolean;
  toggle: (teamId: string, id: string, enabled: boolean) => Promise<ActionState>;
  /** The page address ending in the Embed parameter; the event type's id follows it. */
  embedBase: string;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (rows.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No team event types yet.</p>;
  }
  return (
    <section aria-label="Team event types">
      {error && (
        <p role="alert" className="px-2 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div aria-hidden className={cn(TYPE_ROW, "hidden h-8 border-b border-border text-xs font-medium text-muted-foreground medium:grid")}>
        <span>Name and link</span>
        <span>Kind</span>
        <span>Hosts</span>
        <span>On</span>
        <span />
      </div>
      <ul>
        {rows.map((et) => {
          const bookable = et.schedulingType !== "managed";
          const url = `${appUrl}/team/${teamSlug}/${et.slug}`;
          return (
            <li key={et.id} className={cn(TYPE_ROW, "min-h-14 gap-y-1 border-b border-border py-2 medium:gap-y-0 medium:py-0")}>
              <div className={cn("flex min-w-0 flex-col gap-0.5", !et.enabled && "text-muted-foreground")}>
                {canManage ? (
                  <Link href={`/teams/${teamId}/event-types/${et.id}`} className="truncate text-sm font-medium hover:underline">
                    {et.title}
                  </Link>
                ) : (
                  <span className="truncate text-sm font-medium">{et.title}</span>
                )}
                {bookable && <span className="truncate font-mono text-xs text-muted-foreground">/team/{teamSlug}/{et.slug}</span>}
              </div>
              <div className="col-span-3 row-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground medium:contents medium:text-sm medium:text-foreground">
                <span>
                  <Badge variant="chip">{SCHEDULING_LABELS[et.schedulingType].split(" —")[0]}</Badge>
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span className="truncate">{et.hostsLine}</span>
                  {et.noHosts && (
                    // Without hosts the booking page shows no times at all.
                    <Badge variant="attention">No hosts · no times offered</Badge>
                  )}
                </span>
              </div>
              <span className="col-start-2 row-start-1 flex h-7 items-center medium:col-start-auto medium:row-start-auto">
                {canManage ? (
                  <TeamTypeSwitch teamId={teamId} row={et} toggle={toggle} onError={setError} />
                ) : (
                  !et.enabled && <Badge variant="chip">Off</Badge>
                )}
              </span>
              <span className="col-start-3 row-start-1 medium:col-start-auto medium:row-start-auto">
                <RowMenu label={et.title}>
                  {canManage && (
                    <DropdownMenuItem asChild>
                      <Link href={`/teams/${teamId}/event-types/${et.id}`}>
                        <Pencil aria-hidden />
                        Edit
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {bookable && (
                    <DropdownMenuItem
                      onSelect={async () => {
                        await copyText(url);
                        setCopied(et.id);
                      }}
                    >
                      <Copy aria-hidden />
                      {copied === et.id ? "Link copied" : "Copy link"}
                    </DropdownMenuItem>
                  )}
                  {et.embeddable && (
                    <DropdownMenuItem asChild>
                      <Link href={`${embedBase}${et.id}`} scroll={false}>
                        <Code2 aria-hidden />
                        Embed
                      </Link>
                    </DropdownMenuItem>
                  )}
                  {bookable && (
                    <DropdownMenuItem asChild>
                      <a href={url}>
                        <ExternalLink aria-hidden />
                        Open booking page
                      </a>
                    </DropdownMenuItem>
                  )}
                </RowMenu>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ------------------------------------------------------------------ the team page's bars

export type TeamTab = "types" | "members" | "availability" | "workflows" | "webhooks" | "settings";

/** The top bar's title: the team's name, after its logo when it has one. */
export function TeamTitle({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {logoUrl && <TeamLogo name={name} logoUrl={logoUrl} className="size-5" />}
      <span className="truncate">{name}</span>
    </span>
  );
}

/** The view row of a team's pages: its tabs (the admin ones carry a muted "admin") and, at the end, the viewer's role. */
export function TeamViewRow({ teamId, current, admin, role, children }: { teamId: string; current: TeamTab; admin: boolean; role: TeamCard["role"]; children?: ReactNode }) {
  const base = `/teams/${teamId}`;
  const tabs: { key: TeamTab; label: string; href: string; admin?: boolean }[] = [
    { key: "types", label: "Event types", href: base },
    { key: "members", label: "Members", href: `${base}?tab=members` },
    { key: "availability", label: "Availability", href: `${base}/availability` },
    ...(admin
      ? [
          { key: "workflows" as const, label: "Workflows", href: `${base}?tab=workflows`, admin: true },
          { key: "webhooks" as const, label: "Webhooks", href: `${base}?tab=webhooks`, admin: true },
          { key: "settings" as const, label: "Settings", href: `${base}?tab=settings`, admin: true },
        ]
      : []),
  ];
  return (
    <ViewRow end={`Your role: ${ROLE_LABELS[role]}`}>
      <nav aria-label="Team" className="flex shrink-0 items-center gap-1">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            scroll={false}
            aria-current={t.key === current ? "page" : undefined}
            className="flex h-7 items-center gap-1.5 rounded-md px-2 text-sm hover:bg-accent/60 aria-[current=page]:bg-accent aria-[current=page]:font-medium"
          >
            {t.label}
            {t.admin && <span className="text-xs text-muted-foreground">admin</span>}
          </Link>
        ))}
      </nav>
      {children}
    </ViewRow>
  );
}

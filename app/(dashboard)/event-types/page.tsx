import { Check, CircleCheck, Code, ExternalLink, EyeOff, Funnel, Layers, type LucideIcon, Plus, PowerOff, Search } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import { Banner } from "@/components/banner";
import { TopBarMenu } from "@/components/overflow-menu";
import { BarLabel, PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { ViewChips, ViewRow, ViewTabs } from "@/components/shell/view-row";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getDb } from "@/db/client";
import { EmbedSheet } from "@/features/embed/components/embed-sheet";
import { eventTypeTarget, profileTarget } from "@/features/embed/targets";
import { EventTypeList, type ListRow } from "@/features/event-types/components/event-type-list";
import { CopyPageLinkItem } from "@/features/event-types/components/event-type-row-actions";
import {
  durationLabel,
  EVENT_TYPE_FILTERS,
  type EventTypeFilter,
  type EventTypeListRow,
  FILTER_KEYS,
  filterCounts,
  filterRows,
  type ListText,
  locationLabel,
  ownerTeams,
  rowBadges,
  statusOf,
  teamStatus,
  visibleTeamTypes,
  weekSummary,
} from "@/features/event-types/list-view";
import { countWeekBookings, listMyTeamEventTypes } from "@/features/event-types/server/list";
import { durationsOf, type EventTypeView, listEventTypes } from "@/features/event-types/server/service";
import { getProfile } from "@/features/settings/server/service";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { sessionActor } from "@/features/teams/server/actor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("eventTypes.list");
  return { title: t("title") };
}

type Say = (text: ListText) => string;

function toRow(
  et: EventTypeView,
  weekCounts: Record<string, number>,
  pageUrl: string | null,
  username: string | null,
  say: Say,
  locale: string,
): EventTypeListRow {
  const status = statusOf(et);
  const place = locationLabel(et.locations);
  const week = weekSummary(status, weekCounts[et.id] ?? 0);
  return {
    id: et.id,
    title: et.title,
    slug: et.slug,
    status,
    durations: durationLabel(durationsOf(et), locale),
    location: place.more ? `${say(place.main)} +${place.more}` : say(place.main),
    badges: rowBadges(et).map((b) => ({ ...b, label: say(b.label) })),
    week: { value: week.value, label: say(week.label) },
    url: pageUrl ? `${pageUrl}/${et.slug}` : null,
    embed: eventTypeTarget(username, { slug: et.slug, title: et.title, durations: durationsOf(et) }),
  };
}

/** One glyph per status view, at 16 px beside its word. */
const TAB_ICONS: Record<EventTypeFilter, LucideIcon> = { all: Layers, active: CircleCheck, hidden: EyeOff, off: PowerOff };

/** The end slot's ghost controls: icon and word, the icon alone on a phone (the word stays for screen readers). */
const END_CONTROL = "px-2 font-normal text-muted-foreground max-medium:px-1.5";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** `/event-types` with the given query parameters (empty ones are left out). */
function href(params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `/event-types?${text}` : "/event-types";
}

export default async function EventTypesPage({ searchParams }: PageProps<"/event-types">) {
  const user = await requireUser();
  const [t, locale] = await Promise.all([getTranslations("eventTypes.list"), getLocale()]);
  const say: Say = (text) => ("text" in text ? text.text : t(text.key, text.values));
  const params = await searchParams;
  const error = first(params.error);
  const tab = EVENT_TYPE_FILTERS.find((f) => f.value === first(params.tab))?.value ?? "all";
  const q = (first(params.q) ?? "").slice(0, 100);
  const embedParam = first(params.embed);
  const db = getDb();
  const profile = await getProfile(db, user.id);
  const timeZone = profile?.timeZone ?? "UTC";
  const weekStart = profile?.weekStart ?? 1;
  const [eventTypes, weekCounts, allTeamTypes] = await Promise.all([
    listEventTypes(db, user.id),
    countWeekBookings(db, user.id, { now: requestTime(), timeZone, weekStart }),
    listMyTeamEventTypes(db, sessionActor(user)),
  ]);
  const teamTypes = visibleTeamTypes(allTeamTypes);

  const appUrl = getEnv().APP_URL.replace(/\/$/, "");
  const username = profile?.username ?? user.username ?? null;
  const pageUrl = username ? `${appUrl}/${username}` : null;
  const mine = eventTypes.map((et) => toRow(et, weekCounts, pageUrl, username, say, locale));

  // Owner filter: everyone's by default, or only mine, or one team's (each team that has a row here).
  const teams = ownerTeams(teamTypes);
  const ownerParam = first(params.owner);
  const owner = ownerParam === "me" || teams.some(([id]) => id === ownerParam) ? (ownerParam ?? null) : null;
  const all: ListRow[] = [
    ...(owner && owner !== "me"
      ? []
      : mine.map((row, i) => ({
          kind: "mine" as const,
          row,
          first: i === 0,
          last: i === mine.length - 1,
          title: row.title,
          slug: row.slug,
          status: row.status,
        }))),
    ...(owner === "me"
      ? []
      : teamTypes
          .filter((t) => !owner || t.teamId === owner)
          .map((item) => ({
            kind: "team" as const,
            item,
            status: teamStatus(item),
            title: item.title,
            slug: "",
          }))),
  ];
  const counts = filterCounts(all);
  const rows = filterRows(all, tab, q);

  const keep = { tab: tab === "all" ? null : tab, q: q || null, owner };
  const ownerOptions = [
    { value: null, label: t("ownerAll"), href: href({ ...keep, owner: null }) },
    { value: "me", label: t("ownerMe"), href: href({ ...keep, owner: "me" }) },
    ...teams.map(([id, name]) => ({ value: id, label: name, href: href({ ...keep, owner: id }) })),
  ];
  const ownerLabel = ownerOptions.find((o) => o.value === owner)?.label ?? ownerOptions[0].label;
  const target =
    embedParam === "profile"
      ? profileTarget(username, profile?.name ?? user.name)
      : embedParam?.startsWith("eventType:")
        ? (mine.find((r) => r.id === embedParam.slice("eventType:".length))?.embed ?? null)
        : null;

  return (
    <ShellView sheet={target && <EmbedSheet target={target} closeHref={href(keep)} />}>
      <PageHeader
        className="-mb-4"
        icon="event-types"
        title={t("title")}
        actions={
          <>
            <Button asChild size="bar">
              <Link href="/event-types/new">
                <Plus aria-hidden />
                <BarLabel>{t("newEventType")}</BarLabel>
              </Link>
            </Button>
            <TopBarMenu>
              {pageUrl && <CopyPageLinkItem url={pageUrl} />}
              {username && (
                <DropdownMenuItem asChild>
                  <a href={`/${username}`} target="_blank" rel="noopener">
                    <ExternalLink aria-hidden />
                    {t("previewPage")}
                  </a>
                </DropdownMenuItem>
              )}
              {pageUrl && (
                <DropdownMenuItem asChild>
                  <Link href={href({ ...keep, embed: "profile" })} scroll={false}>
                    <Code aria-hidden />
                    {t("embed")}
                  </Link>
                </DropdownMenuItem>
              )}
            </TopBarMenu>
          </>
        }
      />
      {/* One block, so the chips line sits right under the row and both stay sticky while the list scrolls. */}
      <div className="flex flex-col">
        <ViewRow
          end={
            <>
              {/* Search: a quiet icon and word (the icon alone on a phone) that opens into a field, and stays open while set. */}
              <form action="/event-types" method="get" role="search" className="relative shrink-0">
                {tab !== "all" && <input type="hidden" name="tab" value={tab} />}
                {owner && <input type="hidden" name="owner" value={owner} />}
                <Search
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 left-1.5 size-4 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <input
                  type="search"
                  name="q"
                  defaultValue={q}
                  aria-label={t("search")}
                  placeholder={t("search")}
                  className={`h-7 rounded-md border pl-7 text-sm transition-[width] placeholder:text-muted-foreground focus:w-44 focus:border-input focus:bg-background focus:pr-2 medium:focus:w-56 ${
                    q
                      ? "w-32 border-input bg-background pr-2 medium:w-56"
                      : "w-7 border-transparent bg-transparent pr-0 placeholder:text-transparent max-medium:[&:not(:placeholder-shown):not(:focus)]:w-32 max-medium:[&:not(:placeholder-shown):not(:focus)]:border-input max-medium:[&:not(:placeholder-shown):not(:focus)]:pr-2 hover:bg-muted focus:placeholder:text-muted-foreground medium:w-44 medium:pr-2 medium:placeholder:text-muted-foreground"
                  }`}
                />
              </form>
              {teams.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="bar" aria-label={owner ? t("filterApplied", { count: 1 }) : t("filter")} className={END_CONTROL}>
                      <Funnel className="size-4" strokeWidth={1.75} aria-hidden />
                      <span className="max-medium:sr-only">{t("filter")}</span>
                      {owner && <span className="text-xs text-foreground tabular-nums">{1}</span>}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-44">
                    <DropdownMenuLabel>{t("colOwner")}</DropdownMenuLabel>
                    {ownerOptions.map((o) => (
                      <DropdownMenuItem key={o.value ?? ""} asChild>
                        <Link href={o.href} scroll={false} aria-current={o.value === owner ? "true" : undefined}>
                          <Check aria-hidden className={o.value === owner ? undefined : "invisible"} />
                          {o.label}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          }
        >
          <ViewTabs
            label={t("statusLabel")}
            tabs={EVENT_TYPE_FILTERS.map((f) => {
              const Icon = TAB_ICONS[f.value];
              return {
                label: t(FILTER_KEYS[f.value]),
                count: counts[f.value],
                current: f.value === tab,
                href: href({ ...keep, tab: f.value === "all" ? null : f.value }),
                icon: <Icon strokeWidth={1.75} />,
              };
            })}
          />
        </ViewRow>
        {/* An owner picked in the filter shows as a chip under the row, with its X. */}
        <ViewChips
          chips={owner ? [{ id: "owner", name: t("colOwner"), value: ownerLabel, clearHref: href({ ...keep, owner: null }) }] : []}
          resetHref={href({ ...keep, owner: null })}
        />
        <div className="mt-4 flex flex-col gap-4">
          {typeof error === "string" && <Banner tone="attention" title={error.slice(0, 200)} />}
          {!user.emailVerified && (
            <Banner tone="warning" title={t("verifyTitle")}>
              {t("verifyBody")}
            </Banner>
          )}
          {all.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t.rich("empty", {
                link: (chunks) => (
                  <Link href="/event-types/new" className="text-foreground underline underline-offset-4">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          ) : (
            <EventTypeList rows={rows} canEmbed={Boolean(pageUrl)} />
          )}
        </div>
      </div>
    </ShellView>
  );
}

import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TopBarMenu } from "@/components/overflow-menu";
import { Banner } from "@/components/banner";
import { BarLabel, PageHeader } from "@/components/page-header";
import { ShellView } from "@/components/shell/shell-view";
import { StatTile } from "@/components/stat-tile";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { getDb } from "@/db/client";
import { CalendarAccounts } from "@/features/calendars/components/calendar-accounts";
import { ConnectProvider, ConnectSheet, type ConnectHow, ConnectStatus } from "@/features/calendars/components/connect-section";
import { accountDisplay, CALENDARS_PATH, calendarsSummary, connectionKind, plural } from "@/features/calendars/components/display";
import { SignInCalendarCard, SignInConnectingNotice } from "@/features/calendars/components/sign-in-calendar";
import { listConnections } from "@/features/calendars/server/connections";
import { calendarFromSignInOffer } from "@/features/calendars/server/sign-in";
import { requireUser } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { CALDAV_PRESETS } from "@/lib/integrations/caldav-presets";
import { listProviders } from "@/lib/integrations/registry";

export const metadata: Metadata = { title: "Calendars" };

const ERRORS: Record<string, string> = {
  denied: "The connection was not authorized. Try again and accept the requested permissions.",
  state: "The sign-in took too long or came from another session. Please try again.",
  not_configured: "This provider isn't configured on this instance.",
  connect_failed: "Connecting failed. Please try again.",
  unknown_provider: "Unknown provider.",
};

const OAUTH_MARKS: Record<string, string> = { google: "G", microsoft: "Ms", zoom: "Zm" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const HOWS: ConnectHow[] = ["caldav", "signin", "feed"];

export default async function CalendarsPage({ searchParams }: PageProps<"/settings/calendars">) {
  const user = await requireUser();
  const env = getEnv();
  const params = await searchParams;
  const [connections, signInOffer] = await Promise.all([listConnections(getDb(), user.id, env), calendarFromSignInOffer(getDb(), env, user.id)]);
  // Calendars from the sign-in provider (INT-017) come from signing in, not from "Connect".
  const oauthProviders = listProviders(env).filter(({ provider }) => provider.auth === "oauth2" && !provider.viaSignIn);
  const signInName = env.oidc?.name ?? "";
  const backFromSignIn = params.connected === "oidc_caldav" && Boolean(env.oidc?.caldavUrl);
  const isAdmin = user.role === "admin";
  const summary = calendarsSummary(connections);
  const oauthTiles = oauthProviders
    .filter(({ configured }) => configured)
    .map(({ provider }) => ({ id: provider.id, name: provider.name, mark: OAUTH_MARKS[provider.id] ?? provider.name.slice(0, 2) }));
  const hints = isAdmin
    ? oauthProviders.filter(({ configured }) => !configured).map(({ provider }) => ({ id: provider.id, name: provider.name, hint: provider.configureHint ?? "" }))
    : [];
  const how = HOWS.find((h) => h === one(params.how)) ?? "caldav";
  const presetParam = one(params.preset);
  const preset = presetParam && presetParam in CALDAV_PRESETS ? (presetParam as keyof typeof CALDAV_PRESETS) : "icloud";
  const broken = connections.filter((c) => c.invalid);

  return (
    <ConnectProvider>
      <ShellView sheet={one(params.sheet) === "connect" && <ConnectSheet how={how} preset={preset} signIn={oauthTiles} hints={hints} />}>
        <PageHeader
          icon="calendars"
          title="Calendars"
          actions={
            <>
              <Button size="bar" asChild>
                <Link href={`${CALENDARS_PATH}?sheet=connect`} scroll={false}>
                  <Plus aria-hidden />
                  <BarLabel>Connect calendar</BarLabel>
                </Link>
              </Button>
              <TopBarMenu>
                <DropdownMenuItem asChild>
                  <Link href={`${CALENDARS_PATH}?sheet=connect&how=caldav`} scroll={false}>
                    Connect with CalDAV
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href={`${CALENDARS_PATH}?sheet=connect&how=feed`} scroll={false}>
                    Add a calendar feed
                  </Link>
                </DropdownMenuItem>
              </TopBarMenu>
            </>
          }
        />
        {broken.map((conn) => (
          <Banner key={conn.id} tone="attention" title={`${accountDisplay(conn).title} (${connectionKind(conn)}) needs attention.`}>
            {(conn.lastError ?? "The connection stopped working").replace(/\.+$/, "")}. Bookings are not checked against it.
          </Banner>
        ))}
        {backFromSignIn && <SignInConnectingNotice name={signInName} connected={connections.some((c) => c.viaSignIn)} />}
        {typeof params.connected === "string" && !backFromSignIn && (
          <Alert variant="success">
            <AlertDescription>Connected.</AlertDescription>
          </Alert>
        )}
        {typeof params.error === "string" && (
          <Alert variant="destructive">
            <AlertDescription>{ERRORS[params.error as string] ?? "Something went wrong."}</AlertDescription>
          </Alert>
        )}
        <ConnectStatus />

        {connections.length === 0 ? (
          <p className="text-sm text-muted-foreground">No calendars connected yet. Use Connect calendar so its busy times block your slots.</p>
        ) : (
          <>
            <section aria-label="Summary" className="grid grid-cols-3 gap-3">
              <StatTile label="Checked for conflicts" value={plural(summary.checked, "calendar")} />
              <StatTile
                label="New bookings go to"
                value={summary.destination ? <span className="block truncate">{summary.destination}</span> : <span className="text-muted-foreground">Not set</span>}
              />
              <StatTile label="Connections" value={summary.connections}>
                {summary.needsAttention > 0 && `${summary.needsAttention} needs attention`}
              </StatTile>
            </section>
            <CalendarAccounts connections={connections} oauthProviders={oauthProviders.map(({ provider }) => provider.id)} />
          </>
        )}

        {signInOffer && <SignInCalendarCard name={signInName} offer={signInOffer} />}
      </ShellView>
    </ConnectProvider>
  );
}

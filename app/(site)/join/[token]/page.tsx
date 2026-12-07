import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { membership, team, teamInviteLink } from "@/db/schema";
import { invalidatePublicContext } from "@/features/bookings/server/public-context";
import { getInstanceSettings } from "@/features/instance/server/service";
import { TeamError } from "@/features/teams/server/access";
import { joinByLink } from "@/features/teams/server/invites";
import { getSession, requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { hashToken } from "@/lib/ids";

// The address carries the link's secret: never send it as a referrer, never index it.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("teamMembers.join");
  return { title: t("metaTitle"), robots: { index: false }, referrer: "no-referrer" };
}

/** A token as invite links carry it (base64url); anything else is not looked up. */
const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;
const ERRORS = { RATE_LIMITED: "rateLimited", INVITATION_NOT_FOUND: "invalid", EMAIL_NOT_VERIFIED: "verify", ALREADY_MEMBER: "already" } as const;
type Problem = (typeof ERRORS)[keyof typeof ERRORS] | "failed";
const SHOWN = ["rateLimited", "invalid", "verify", "failed"] as const;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Joins the signed-in person through the link, then shows the page again with what happened. */
async function join(token: string) {
  "use server";
  const signedIn = await requireUser();
  let outcome = "joined=1";
  try {
    await joinByLink(getDb(), { id: signedIn.id, emailVerified: signedIn.emailVerified }, token, Date.now());
    // Event types that take every team member gain a host: booking pages change.
    invalidatePublicContext();
  } catch (error) {
    if (!(error instanceof TeamError)) throw error;
    outcome = `error=${(ERRORS as Partial<Record<TeamError["code"], Problem>>)[error.code] ?? "failed"}`;
  }
  redirect(`/join/${encodeURIComponent(token)}?${outcome}`);
}

/** The link's team, while the link still lets people in. */
async function openLink(token: string, now: number) {
  if (!TOKEN.test(token)) return null;
  const [row] = await getDb()
    .select({ teamId: team.id, teamName: team.name, expiresAt: teamInviteLink.expiresAt, maxUses: teamInviteLink.maxUses, uses: teamInviteLink.uses })
    .from(teamInviteLink)
    .innerJoin(team, eq(team.id, teamInviteLink.teamId))
    .where(eq(teamInviteLink.tokenHash, hashToken(token)));
  if (!row || row.expiresAt.getTime() <= now || (row.maxUses !== null && row.uses >= row.maxUses)) return null;
  return row;
}

function Card({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center bg-muted medium:px-4 medium:py-12">
      <div className="flex w-full max-w-[560px] flex-col gap-4 rounded-xl border border-border bg-card p-6 max-medium:flex-1 max-medium:rounded-none max-medium:border-x-0">
        {children}
      </div>
    </main>
  );
}

/**
 * Where a team invite link leads (a site page). Signed out, it goes to sign-in and comes back
 * here. Signed in, it names the team and offers Join; whoever joins is a team member. Opening it
 * changes nothing: joining takes the button.
 */
export default async function JoinPage({ params, searchParams }: PageProps<"/join/[token]">) {
  const { token } = await params;
  const here = `/join/${encodeURIComponent(token)}`;
  if (!(await getSession())) redirect(`/login?next=${encodeURIComponent(here)}`);
  const signedIn = await requireUser();
  const query = await searchParams;
  const [t, settings] = await Promise.all([getTranslations("teamMembers.join"), getInstanceSettings(getDb())]);
  const db = getDb();
  const link = await openLink(token, requestTime());
  const [mine] = link
    ? await db
        .select({ userId: membership.userId })
        .from(membership)
        .where(and(eq(membership.teamId, link.teamId), eq(membership.userId, signedIn.id)))
    : [];

  const home = (
    <div>
      <Button asChild variant="outline">
        <Link href="/dashboard">{t("home")}</Link>
      </Button>
    </div>
  );

  if (mine && link) {
    return (
      <Card>
        <h1 data-type-exception className="text-xl font-semibold">
          {one(query.joined) ? t("joined", { team: link.teamName }) : t("already", { team: link.teamName })}
        </h1>
        <p className="text-muted-foreground">{t("next")}</p>
        {home}
      </Card>
    );
  }
  if (!link) {
    return (
      <Card>
        <Alert variant="destructive">
          <AlertDescription>{t("invalid")}</AlertDescription>
        </Alert>
        {home}
      </Card>
    );
  }

  // "already" never gets here: a member sees the line above.
  const said = SHOWN.find((p) => p === one(query.error)) ?? null;
  const unverified = !signedIn.emailVerified;
  return (
    <Card>
      <h1 data-type-exception className="text-xl font-semibold">
        {t("title", { team: link.teamName })}
      </h1>
      <p>{t("intro", { team: link.teamName, appName: settings.appName })}</p>
      <p className="text-sm text-muted-foreground">{t("signedInAs", { email: signedIn.email })}</p>
      {(unverified || said) && (
        <Alert variant="destructive">
          <AlertDescription>{unverified ? t("verify") : t(said ?? "failed")}</AlertDescription>
        </Alert>
      )}
      {unverified ? (
        home
      ) : (
        <form action={join.bind(null, token)}>
          <Button type="submit" size="lg">
            {t("join", { team: link.teamName })}
          </Button>
        </form>
      )}
    </Card>
  );
}

import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Panel } from "@/components/shell/panel";
import { PanelDrawer } from "@/components/shell/panel-drawer";
import { ShellProvider } from "@/components/shell/shell-provider";
import { SourceFooter } from "@/components/source-footer";
import { getDb } from "@/db/client";
import { getInstanceSettings } from "@/features/instance/server/service";
import { ThemeSync } from "@/features/dashboard/components/shell-controls";
import { ImpersonationBannerSlot } from "@/features/impersonation/components/impersonation-banner-slot";
import { buildNav } from "@/features/dashboard/nav";
import { hasInvalidCredentials } from "@/features/calendars/server/connections";
import { countHostBookings } from "@/features/bookings/server/service";
import { listSchedules } from "@/features/schedules/server/service";
import { getProfile } from "@/features/settings/server/service";
import { listMyTeams } from "@/features/teams/server/service";
import { requireUser } from "@/lib/auth/session";
import { requestTime } from "@/lib/clock";
import { getEnv } from "@/lib/env";
import { userGuideUrl } from "@/lib/help";
import pkg from "@/package.json";
import { DASHBOARD_NAMESPACES } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/provider";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const db = getDb();
  const isAdmin = user.role === "admin";
  const [profile, brokenCalendars, counts, teams, schedules, settings, navText] = await Promise.all([
    getProfile(db, user.id),
    hasInvalidCredentials(db, user.id),
    countHostBookings(db, user.id, { now: requestTime() }),
    // An admin reaches every team through Administration > Teams; the menu lists a manager's teams.
    isAdmin ? [] : listMyTeams(db, user.id),
    listSchedules(db, user.id),
    getInstanceSettings(db),
    getTranslations("shell.nav"),
  ]);
  // In name order, as listMyTeams returns them.
  const managedTeams = teams.filter((team) => team.isManager).map((team) => ({ id: team.id, name: team.name }));
  const sections = buildNav({ counts, schedules, managedTeams, isAdmin, brokenCalendars }, navText);
  const panelProps = {
    sections,
    settings,
    account: { name: user.name, email: user.email, isAdmin, username: profile?.username ?? null, appUrl: getEnv().APP_URL, helpUrl: userGuideUrl(pkg.version, getEnv().SOURCE_URL) },
  };

  return (
    <I18nProvider namespaces={DASHBOARD_NAMESPACES}>
    <ShellProvider>
      {/* App shell: one screen tall; the panel stays put and only the main view scrolls. At wide, a page
          with a sheet gets room for it: the fixed sheet covers this right padding. */}
      <div className="relative flex h-svh overflow-hidden wide:has-[[data-shell=sheet]]:pr-[var(--shell-sheet)]">
        <ThemeSync theme={profile?.theme ?? "system"} />
        <div className="hidden wide:flex">
          <Panel {...panelProps} />
        </div>
        <PanelDrawer>
          <Panel {...panelProps} />
        </PanelDrawer>
        {/* `relative` makes this scroller the containing block of absolutely positioned descendants
            (Radix renders its hidden form inputs that way); otherwise they escape the scroll box,
            stretch the document and the whole window scrolls past the shell. */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* ADM-016: while an admin is signed in as this member; stays put above the scrolling view. */}
          <ImpersonationBannerSlot />
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
            <main data-shell="main" className="flex flex-1 flex-col">
              {children}
            </main>
            <SourceFooter />
          </div>
        </div>
      </div>
    </ShellProvider>
    </I18nProvider>
  );
}

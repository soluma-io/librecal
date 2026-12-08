"use client";

import { AppWindow, Building2, CircleHelp, CreditCard, KeyRound, Palette, ScrollText, ShieldCheck, SlidersHorizontal, User, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, type ReactNode, useContext, useRef } from "react";
import { ConfigTopBar, type Crumb } from "@/components/config-page";
import { useCurrentTabInView } from "@/components/shell/use-tab-fit";
import { cn } from "@/lib/cn";
import { sectionAt, settingsGroups, type SettingsSectionId } from "../sections";

const ICONS: Record<SettingsSectionId, LucideIcon> = {
  profile: User,
  preferences: SlidersHorizontal,
  security: ShieldCheck,
  integrations: AppWindow,
  help: CircleHelp,
  general: Building2,
  users: Users,
  access: KeyRound,
  branding: Palette,
  payments: CreditCard,
  "audit-log": ScrollText,
};

const IsAdmin = createContext(false);

/** Set once by the Settings layout: whether the Organization group shows. */
export function SettingsRoleProvider({ isAdmin, children }: { isAdmin: boolean; children: ReactNode }) {
  return <IsAdmin.Provider value={isAdmin}>{children}</IsAdmin.Provider>;
}

/** The sections a person can open, by group: a column beside the page from 1024 px, a row of tabs under the top bar below. */
function SettingsNav({ current }: { current: SettingsSectionId | null }) {
  const t = useTranslations("settings.nav");
  const isAdmin = useContext(IsAdmin);
  const rowRef = useRef<HTMLElement>(null);
  useCurrentTabInView(rowRef, current ?? "");
  const groups = settingsGroups(isAdmin);
  return (
    <nav
      ref={rowRef}
      aria-label={t("label")}
      data-settings-nav=""
      className={cn(
        "sticky top-[calc(var(--shell-bar)+1px)] z-10 flex h-[var(--shell-row)] shrink-0 items-center gap-1 overflow-x-auto border-b border-border bg-background px-3",
        "wide:static wide:h-auto wide:w-[220px] wide:flex-col wide:items-stretch wide:gap-4 wide:self-start wide:overflow-visible wide:border-b-0 wide:bg-transparent wide:px-0 wide:pt-6",
      )}
    >
      {groups.map((group) => (
        <div key={group.id} role="group" aria-labelledby={`settings-group-${group.id}`} className="flex shrink-0 items-center gap-1 wide:flex-col wide:items-stretch wide:gap-px">
          <h2 id={`settings-group-${group.id}`} className={cn("px-2 text-xs font-medium text-muted-foreground", groups.length > 1 ? "max-wide:sr-only wide:pb-1" : "sr-only")}>
            {t(`groups.${group.id}`)}
          </h2>
          {group.sections.map((section) => {
            const Icon = ICONS[section.id];
            return (
              <Link
                key={section.id}
                href={section.href}
                data-tab={section.id}
                aria-current={section.id === current ? "page" : undefined}
                className="flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-sm whitespace-nowrap text-muted-foreground hover:bg-accent/60 hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground pointer-coarse:h-11"
              >
                <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                {t(`sections.${section.id}`)}
              </Link>
            );
          })}
          {group.id === "account" && groups.length > 1 && <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-border wide:hidden" />}
        </div>
      ))}
    </nav>
  );
}

/**
 * One Settings page: the top bar ("Settings / Users / Ana Ruiz", the page's "+ <object>" and ⋮), the
 * section nav, then the page's own column (760 at most). Configuration pages keep their look; this is
 * only the frame around them.
 */
export function SettingsFrame({ crumbs = [], title, actions, tabs, footer, sectionHref: sectionLink, wide = false, children }: {
  /** Levels between the section and this page (a user's page: the user). */
  crumbs?: Crumb[];
  title?: string;
  actions?: ReactNode;
  /** A sub-page's own tabs (Branding: General, Theme, Emails), under the frame's nav. */
  tabs?: ReactNode;
  /** An editor's SaveFooter, pinned to the foot of the column. */
  footer?: ReactNode;
  /** Where the section's crumb leads on a sub-page, when not to the section itself (an app: its tab). */
  sectionHref?: string;
  /** A wide table (the audit log): the column takes the page's full width instead of 760. */
  wide?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("settings.nav");
  const pathname = usePathname();
  const current = sectionAt(pathname);
  const sectionLabel = current ? t(`sections.${current}`) : t("title");
  const sectionHref = current ? (crumbs.length > 0 ? sectionLink ?? pathname.split("/").slice(0, current === "profile" ? 2 : 3).join("/") : undefined) : undefined;
  const path: Crumb[] = [{ label: t("title"), href: "/settings" }, { label: sectionLabel, href: sectionHref }, ...crumbs];
  return (
    <div className="flex flex-1 flex-col">
      <ConfigTopBar crumbs={path} title={title ?? path[path.length - 1]!.label} actions={actions} />
      <div className="flex flex-1 flex-col wide:flex-row wide:gap-8 wide:px-6">
        <SettingsNav current={current} />
        <div className="flex min-w-0 flex-1 flex-col">
          {tabs && <div className="max-wide:[&>[data-shell=view-row]]:static">{tabs}</div>}
          <div className={cn("flex w-full min-w-0 flex-1 flex-col gap-8", !wide && "max-w-[760px]", "px-4 pt-6 medium:px-8 wide:px-0", footer ? "pb-0" : "pb-20")}>
            {children}
            {footer && <div className="contents wide:[&>[data-shell=save-footer]]:mx-0 wide:[&>[data-shell=save-footer]]:px-0">{footer}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

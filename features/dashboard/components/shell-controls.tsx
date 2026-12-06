"use client";

import { ChevronDown, CircleHelp, Code, Copy, ExternalLink, LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { type ThemePreference, useTheme } from "@/components/theme-provider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth/client";

export type AccountMenuProps = {
  name: string;
  email: string;
  isAdmin: boolean;
  /** The public page's username; without one the "Your booking page" group is left out. */
  username: string | null;
  /** The instance's public origin, for the page's link. */
  appUrl: string;
  /** The user guide the Help item opens (lib/help.ts). */
  helpUrl: string;
};

/** The head's account menu: who you are, your booking page, settings, help, theme, sign out. */
export function AccountMenu({ name, email, isAdmin, username, appUrl, helpUrl }: AccountMenuProps) {
  const t = useTranslations("shell.account");
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const pageUrl = username ? `${appUrl.replace(/\/$/, "")}/${username}` : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("menu")}
        className="flex h-7 min-w-0 flex-1 items-center justify-end gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-sidebar-accent/60 aria-expanded:bg-sidebar-accent"
      >
        <span className="truncate">{email}</span>
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
          <span className="truncate font-medium text-foreground">{name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {t("emailRole", { email, role: isAdmin ? "admin" : "member" })}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {username && pageUrl && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t("bookingPage")}</DropdownMenuLabel>
              <DropdownMenuItem
                onSelect={async () => {
                  try {
                    await navigator.clipboard.writeText(pageUrl);
                    setCopied(true);
                  } catch {
                    // Clipboard access denied (insecure context or permissions): nothing to confirm.
                  }
                }}
              >
                <Copy aria-hidden />
                <span className="truncate">{t("copyLink", { url: pageUrl.replace(/^https?:\/\//, "") })}</span>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={`/${username}`} target="_blank" rel="noopener">
                  <ExternalLink aria-hidden />
                  {t("previewPage")}
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/event-types?embed=profile">
                  <Code aria-hidden />
                  {t("embed")}
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem asChild>
          <Link href="/settings/profile">
            <Settings aria-hidden />
            {t("settings")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={helpUrl} target="_blank" rel="noopener">
            <CircleHelp aria-hidden />
            {t("help")}
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{t("theme")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup aria-label={t("theme")} value={theme} onValueChange={(value) => setTheme(value as ThemePreference)}>
            <DropdownMenuRadioItem value="system">{t("themeSystem")}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="light">{t("themeLight")}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">{t("themeDark")}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            await authClient.signOut();
            router.push("/login");
            router.refresh();
          }}
        >
          <LogOut aria-hidden />
          {t("signOut")}
        </DropdownMenuItem>
        <span className="sr-only" aria-live="polite">
          {copied ? t("linkCopied") : ""}
        </span>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Applies the theme saved in the user's profile once per session load. */
export function ThemeSync({ theme }: { theme: "system" | "light" | "dark" }) {
  const { setTheme } = useTheme();
  useEffect(() => setTheme(theme), [theme, setTheme]);
  return null;
}

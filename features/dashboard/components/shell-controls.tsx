"use client";

import { ChevronDown, Code, Copy, ExternalLink, LogOut, Settings } from "lucide-react";
import Link from "next/link";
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
};

/** The head's account menu: who you are, your booking page, settings, theme, sign out. */
export function AccountMenu({ name, email, isAdmin, username, appUrl }: AccountMenuProps) {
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
        aria-label="Account menu"
        className="flex h-7 min-w-0 flex-1 items-center justify-end gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-sidebar-accent/60 aria-expanded:bg-sidebar-accent"
      >
        <span className="truncate">{email}</span>
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
          <span className="truncate font-medium text-foreground">{name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {email}, {isAdmin ? "Administrator" : "Member"}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {username && pageUrl && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Your booking page</DropdownMenuLabel>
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
                <span className="truncate">Copy link: {pageUrl.replace(/^https?:\/\//, "")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={`/${username}`} target="_blank" rel="noopener">
                  <ExternalLink aria-hidden />
                  Preview page
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/event-types?embed=profile">
                  <Code aria-hidden />
                  Embed
                </Link>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem asChild>
          <Link href="/settings/profile">
            <Settings aria-hidden />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Theme</DropdownMenuLabel>
          <DropdownMenuRadioGroup aria-label="Theme" value={theme} onValueChange={(value) => setTheme(value as ThemePreference)}>
            <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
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
          Sign out
        </DropdownMenuItem>
        <span className="sr-only" aria-live="polite">
          {copied ? "Link copied" : ""}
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

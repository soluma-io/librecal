"use client";

import { Copy, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { deletePrivateLinkAction } from "../server/extras-actions";
import { PrivateLinkSheet } from "./private-link-sheet";

export type PrivateLinkItem = {
  id: string;
  url: string;
  status: "active" | "used" | "expired";
  /** Dates as YYYY-MM-DD. */
  expires: string | null;
  used: string | null;
};

const STATUS_KEY = { active: "statusActive", used: "statusUsed", expired: "statusExpired" } as const;

/** The link's code (its `link` parameter), shown in place of the whole address. */
const codeOf = (url: string) => new URL(url).searchParams.get("link") ?? url;

/** Single-use links for this event type (EVT-015): a list, and "New link" opens the sheet (`?link=new`). */
export function PrivateLinksPanel({ eventTypeId, links, linkOnly }: { eventTypeId: string; links: PrivateLinkItem[]; linkOnly: boolean }) {
  const [deleting, startDelete] = useTransition();
  const t = useTranslations("eventTypes.privateLinks");
  /** "Expires 2026-12-31, unused", "Used 2026-09-28": the row's quiet line. */
  const describe = (l: PrivateLinkItem): string => {
    if (l.status === "used") return l.used ? t("lineUsedOn", { date: l.used }) : t("lineUsed");
    if (l.status === "expired") return l.expires ? t("lineExpiredOn", { date: l.expires }) : t("lineExpired");
    return l.expires ? t("lineExpires", { date: l.expires }) : t("lineNever");
  };
  const pathname = usePathname();
  const search = useSearchParams();
  const closeParams = new URLSearchParams(search);
  closeParams.delete("link");
  const closeHref = closeParams.size ? `${pathname}?${closeParams}` : pathname;
  const openParams = new URLSearchParams(search);
  openParams.set("link", "new");

  return (
    <section aria-labelledby="links-title" className="flex flex-col gap-2">
      <h2 id="links-title" className="text-sm font-semibold">
        {t("heading")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t("intro")} {linkOnly ? t("introOnly") : t("introHint")}
      </p>
      {links.length > 0 && (
        <ul className="flex flex-col">
          {links.map((l) => (
            <li key={l.id} className="flex min-h-14 items-center gap-3 border-b border-border px-2">
              <div className="flex min-w-0 flex-1 flex-col py-2">
                <code className="truncate text-sm">{codeOf(l.url)}</code>
                <span className="text-xs text-muted-foreground">{describe(l)}</span>
              </div>
              <Badge variant="chip">{t(STATUS_KEY[l.status])}</Badge>
              <RowMenu label={t("rowLabel", { code: codeOf(l.url).slice(0, 6) })}>
                {l.status === "active" && (
                  <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(l.url)}>
                    <Copy aria-hidden />
                    {t("copyLink")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  variant="destructive"
                  disabled={deleting}
                  onSelect={() => startDelete(() => deletePrivateLinkAction(eventTypeId, l.id))}
                >
                  <Trash2 aria-hidden />
                  {t("delete")}
                </DropdownMenuItem>
              </RowMenu>
            </li>
          ))}
        </ul>
      )}
      {/* Inside a form section: a link styled as a button, not a quick action of the main view. */}
      <Button asChild variant="outline" className="self-start">
        <Link href={`${pathname}?${openParams}`} scroll={false}>
          <Plus aria-hidden />
          {t("newLink")}
        </Link>
      </Button>
      {search.get("link") === "new" && <PrivateLinkSheet eventTypeId={eventTypeId} closeHref={closeHref} />}
    </section>
  );
}

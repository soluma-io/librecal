"use client";

import { Copy, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { RowMenu } from "@/components/overflow-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { deletePrivateLinkAction } from "../server/extras-actions";
import { PrivateLinkSheet } from "./private-link-sheet";

export type PrivateLinkItem = { id: string; url: string; status: "active" | "used" | "expired"; expires: string | null };

const STATUS_LABEL = { active: "Unused", used: "Used", expired: "Expired" } as const;

/** The link's code (its `link` parameter), shown in place of the whole address. */
const codeOf = (url: string) => new URL(url).searchParams.get("link") ?? url;

/** "Expires Dec 31, unused": the row's quiet line. */
function describe(l: PrivateLinkItem): string {
  if (l.status !== "active") return STATUS_LABEL[l.status].toLowerCase();
  return l.expires ? `Expires ${l.expires}, unused` : "Never expires, unused";
}

/** Single-use links for this event type (EVT-015): a list, and "New link" opens the sheet (`?link=new`). */
export function PrivateLinksPanel({ eventTypeId, links, linkOnly }: { eventTypeId: string; links: PrivateLinkItem[]; linkOnly: boolean }) {
  const [deleting, startDelete] = useTransition();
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
        Single-use links
      </h2>
      <p className="text-sm text-muted-foreground">
        Each link can book this event once.{" "}
        {linkOnly ? "This event type can only be booked with such a link." : "Turn on “Only bookable with a single-use link” under Advanced to require one."}
      </p>
      {links.length > 0 && (
        <ul className="flex flex-col">
          {links.map((l) => (
            <li key={l.id} className="flex min-h-14 items-center gap-3 border-b border-border px-2">
              <div className="flex min-w-0 flex-1 flex-col py-2">
                <code className="truncate text-sm">{codeOf(l.url)}</code>
                <span className="text-xs text-muted-foreground">{describe(l)}</span>
              </div>
              <Badge variant="chip">{STATUS_LABEL[l.status]}</Badge>
              <RowMenu label={`link ${codeOf(l.url).slice(0, 6)}`}>
                {l.status === "active" && (
                  <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(l.url)}>
                    <Copy aria-hidden />
                    Copy link
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  variant="destructive"
                  disabled={deleting}
                  onSelect={() => startDelete(() => deletePrivateLinkAction(eventTypeId, l.id))}
                >
                  <Trash2 aria-hidden />
                  Delete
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
          New link
        </Link>
      </Button>
      {search.get("link") === "new" && <PrivateLinkSheet eventTypeId={eventTypeId} closeHref={closeHref} />}
    </section>
  );
}

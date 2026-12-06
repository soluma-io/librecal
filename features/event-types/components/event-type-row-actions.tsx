"use client";

import { ArrowDown, ArrowUp, Code2, Copy, CopyPlus, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useOptimistic, useState, useTransition } from "react";
import { RowMenu } from "@/components/overflow-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import {
  deleteEventTypeAction,
  duplicateEventTypeAction,
  moveEventTypeAction,
  toggleEventTypeAction,
} from "../server/actions";

/** The row's on/off switch: flips at once, then the server action confirms it. */
export function EventTypeSwitch({ id, title, enabled }: { id: string; title: string; enabled: boolean }) {
  const [optimistic, setOptimistic] = useOptimistic(enabled);
  const [pending, startTransition] = useTransition();
  const t = useTranslations("eventTypes.rowActions");
  return (
    <span className="flex h-7 items-center">
      <Switch
        checked={optimistic}
        disabled={pending}
        aria-label={t("switchLabel", { title })}
        onCheckedChange={(checked) =>
          startTransition(async () => {
            setOptimistic(checked);
            await toggleEventTypeAction(id, checked);
          })
        }
      />
    </span>
  );
}

/** The top bar ⋮'s "Copy page link": writes the booking page's address to the clipboard. */
export function CopyPageLinkItem({ url }: { url: string }) {
  const t = useTranslations("eventTypes.list");
  return (
    <DropdownMenuItem
      onSelect={async () => {
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          // Clipboard access denied (insecure context or permissions): nothing to confirm.
        }
      }}
    >
      <Copy aria-hidden />
      {t("copyPageLink")}
    </DropdownMenuItem>
  );
}

/** The row's ⋮: copy link, edit, embed, duplicate, reorder, delete (with confirmation). */
export function EventTypeRowMenu({
  id,
  title,
  url,
  canEmbed,
  first,
  last,
}: {
  id: string;
  title: string;
  url: string | null;
  /** False hides "Embed" (no username yet). */
  canEmbed: boolean;
  first: boolean;
  last: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const t = useTranslations("eventTypes.rowActions");
  const pathname = usePathname();
  const search = useSearchParams();
  const run = (action: () => Promise<void>) => startTransition(action);
  const embedParams = new URLSearchParams(search);
  embedParams.set("embed", `eventType:${id}`);
  embedParams.delete("embedTab");

  return (
    <>
      <RowMenu label={title}>
        {url && (
          <DropdownMenuItem
            onSelect={async () => {
              try {
                await navigator.clipboard.writeText(url);
              } catch {
                // Clipboard access denied (insecure context or permissions): nothing to confirm.
              }
            }}
          >
            <Copy aria-hidden />
            {t("copyLink")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link href={`/event-types/${id}`}>
            <Pencil aria-hidden />
            {t("edit")}
          </Link>
        </DropdownMenuItem>
        {canEmbed && (
          <DropdownMenuItem asChild>
            <Link href={`${pathname}?${embedParams}`} scroll={false}>
              <Code2 aria-hidden />
              {t("embed")}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={pending} onSelect={() => run(() => duplicateEventTypeAction(id))}>
          <CopyPlus aria-hidden />
          {t("duplicate")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={first || pending} onSelect={() => run(() => moveEventTypeAction(id, "up"))}>
          <ArrowUp aria-hidden />
          {t("moveUp")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={last || pending} onSelect={() => run(() => moveEventTypeAction(id, "down"))}>
          <ArrowDown aria-hidden />
          {t("moveDown")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <Trash2 aria-hidden />
          {t("delete")}
        </DropdownMenuItem>
      </RowMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle", { title })}</AlertDialogTitle>
            <AlertDialogDescription>{t("deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => run(() => deleteEventTypeAction(id))}>
              {t("deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

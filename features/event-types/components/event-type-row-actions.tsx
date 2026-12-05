"use client";

import { ArrowDown, ArrowUp, Code2, Copy, CopyPlus, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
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
  return (
    <span className="flex h-7 items-center">
      <Switch
        checked={optimistic}
        disabled={pending}
        aria-label={`${title} can be booked`}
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
      Copy page link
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
            Copy link
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link href={`/event-types/${id}`}>
            <Pencil aria-hidden />
            Edit
          </Link>
        </DropdownMenuItem>
        {canEmbed && (
          <DropdownMenuItem asChild>
            <Link href={`${pathname}?${embedParams}`} scroll={false}>
              <Code2 aria-hidden />
              Embed
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={pending} onSelect={() => run(() => duplicateEventTypeAction(id))}>
          <CopyPlus aria-hidden />
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem disabled={first || pending} onSelect={() => run(() => moveEventTypeAction(id, "up"))}>
          <ArrowUp aria-hidden />
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={last || pending} onSelect={() => run(() => moveEventTypeAction(id, "down"))}>
          <ArrowDown aria-hidden />
          Move down
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
          <Trash2 aria-hidden />
          Delete
        </DropdownMenuItem>
      </RowMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Its booking link stops working and this can’t be undone. An event type with upcoming bookings can’t be
              deleted: turn it off instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => run(() => deleteEventTypeAction(id))}>
              Delete event type
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

"use client";
import { ArrowLeft, X } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** Open Radix layers (dialogs, alert dialogs, menus, popovers, selects) close on Escape themselves. */
const LAYER = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]';

export function SheetClose({ closeHref }: { closeHref: string }) {
  const t = useTranslations("common");
  const router = useRouter();
  useEffect(() => {
    // Capture on window runs before Radix's document listener, while the layer is still open.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (document.querySelector(LAYER)) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true']") && !target.closest("[data-shell=sheet]")) return;
      router.replace(closeHref, { scroll: false });
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [closeHref, router]);
  return (
    <Link href={closeHref} scroll={false} aria-label={t("close")} className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
      <X className="hidden size-4 medium:block" aria-hidden />
      <ArrowLeft className="size-4 medium:hidden" aria-hidden />
    </Link>
  );
}

/**
 * The sheet footer's Cancel: an outline button the height of its action, back to the page under the sheet
 * (where the head's close leads), like the save footer's Cancel. A sheet that edits nothing (a booking, the
 * embed code) says Close instead: there is nothing to cancel, and on a booking "Cancel" reads as cancelling it.
 */
export function SheetCancel({ closeHref, label = "cancel" }: { closeHref: string; label?: SheetDismiss }) {
  const t = useTranslations("common");
  return (
    <Button asChild variant="outline" size="primary" className="max-medium:h-12 max-medium:flex-1 max-medium:text-[15px]" data-sheet-cancel>
      <Link href={closeHref} scroll={false}>{t(label)}</Link>
    </Button>
  );
}

/** What the sheet footer's way back says: Cancel on a form (it drops the changes), Close on a sheet that edits nothing. */
export type SheetDismiss = "cancel" | "close";

"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { SheetAction } from "./sheet-shortcut";

/**
 * A full-page editor's footer (layout standard: Save is never in the top bar): PageFrame's `footer`,
 * pinned to the foot of the main view across its width, a note on the left (unsaved changes, an error), then Cancel, Save with its ⌘↵, and
 * the page's ⋮ when it has one. Save presses on ⌘↵ wherever focus is in the page.
 */
export function SaveFooter({ form, label, disabled, saving, cancel, menu, note }: {
  /** The `<form id>` Save submits. */
  form: string;
  label: string;
  disabled?: boolean;
  saving?: boolean;
  /** Where Cancel goes; no Cancel without it. */
  cancel?: { href: string; label: string };
  menu?: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div
      data-shell="save-footer"
      className="sticky bottom-0 z-10 -mx-4 mt-auto flex min-h-12 items-center gap-2 border-t border-border bg-background/95 px-4 py-2 backdrop-blur"
    >
      <div className="min-w-0 flex-1 truncate text-xs text-muted-foreground" aria-live="polite">{note}</div>
      {cancel && (
        <Button asChild variant="ghost" size="primary" className="max-medium:h-12">
          <Link href={cancel.href}>{cancel.label}</Link>
        </Button>
      )}
      <SheetAction form={form} disabled={disabled || saving} scope="page">
        {saving && <Spinner className="size-3" />}
        {label}
      </SheetAction>
      {menu}
    </div>
  );
}

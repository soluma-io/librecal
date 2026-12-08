"use client";

import { useEffect } from "react";

/** Open Radix layers (dialogs, menus, popovers, selects) own the keyboard themselves. */
const LAYER = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]';

/**
 * The app's page-wide keys (layout standard, Keyboard), when nothing is being typed: N opens the top
 * bar's "+ <object>", / puts the cursor in the page's search. Esc and ⌘↵ belong to the side panel
 * (SheetClose, SheetAction).
 */
export function ShellShortcuts() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if ((key !== "n" && key !== "/") || event.metaKey || event.ctrlKey || event.altKey || event.isComposing || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='combobox']")) return;
      if (document.querySelector(LAYER) || document.querySelector("[data-shell=sheet]")) return;
      if (key === "/") {
        const search = document.querySelector<HTMLInputElement>("[data-shell=main] [role=search] input:not([type=hidden])");
        if (!search) return;
        event.preventDefault();
        search.focus();
        return;
      }
      const action = document.querySelector<HTMLElement>("[data-shell=top-bar] [data-primary-action]");
      if (!action) return;
      event.preventDefault();
      action.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}

"use client";
import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

/** Open Radix layers (dialogs, alert dialogs, menus, popovers, selects) own Enter and Escape themselves. */
const LAYER = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]';

const noop = () => () => {};
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * The sheet footer's main button. It shows its shortcut ("Ctrl ↵" on the server and off Apple
 * platforms, "⌘↵" on them) and runs on Mod+Enter while focus is in the sheet or on the page body.
 */
export function SheetAction({ form, type = "submit", onClick, children }: {
  form?: string; type?: "submit" | "button"; onClick?: () => void; children: ReactNode;
}) {
  const t = useTranslations("shell.chrome");
  const ref = useRef<HTMLButtonElement>(null);
  const apple = useSyncExternalStore(noop, isApple, () => false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const button = ref.current;
      if (!button || event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing || button.disabled) return;
      if (document.querySelector(LAYER)) return;
      const active = document.activeElement;
      if (active && active !== document.body && !active.closest("[data-shell=sheet]")) return;
      event.preventDefault();
      if (button.form) button.form.requestSubmit(button);
      else button.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Button ref={ref} type={type} form={form} onClick={onClick} data-sheet-action="" aria-keyshortcuts="Meta+Enter Control+Enter">
      {children}
      <Kbd aria-hidden>{apple ? "⌘↵" : t("shortcutCtrlEnter")}</Kbd>
    </Button>
  );
}

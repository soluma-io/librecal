"use client";

import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useShell } from "./shell-provider";

/** The panel as a drawer from the left, below wide. */
export function PanelDrawer({ children }: { children: ReactNode }) {
  const { navOpen, setNavOpen } = useShell();
  return (
    <Sheet open={navOpen} onOpenChange={setNavOpen}>
      <SheetContent
        side="left"
        showCloseButton={false}
        className="gap-0 p-0 data-[side=left]:w-[var(--shell-drawer-phone)] data-[side=left]:medium:w-[var(--shell-drawer)] data-[side=left]:sm:max-w-none wide:hidden"
      >
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <SheetDescription className="sr-only">Main navigation</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  );
}

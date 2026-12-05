"use client";

import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useShell } from "./shell-provider";

/** The hamburger at the start of the top bar, below wide: opens the panel as a drawer. */
export function MenuButton() {
  const { setNavOpen } = useShell();
  return (
    <Button variant="ghost" size="icon" aria-label="Open menu" className="-ml-1 size-7 wide:hidden pointer-coarse:size-11" onClick={() => setNavOpen(true)}>
      <Menu className="size-4" aria-hidden />
    </Button>
  );
}

"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { useShell } from "./shell-provider";

/** A link in the sidebar: following it also closes the drawer (below 1024 px). */
export function DrawerLink({ onClick, ...props }: ComponentProps<typeof Link>) {
  const { setNavOpen } = useShell();
  return (
    <Link
      {...props}
      onClick={(event) => {
        setNavOpen(false);
        onClick?.(event);
      }}
    />
  );
}

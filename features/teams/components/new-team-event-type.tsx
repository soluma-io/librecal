"use client";

import { ChevronDown, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PHONE_ICON_ONLY, PhoneLabel } from "@/components/shell/primary-action";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/**
 * The team's Event types tab's "+ Event type": the top bar's one primary action, which first asks
 * the kind (collective, round robin, managed), since a new team event type is made as one. N opens
 * the menu like a click does (Radix opens it on pointer down, so a plain click is handled here).
 */
export function NewTeamEventTypeAction({ label, kinds }: { label: string; kinds: readonly { href: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button size="primary" data-primary-action="" aria-keyshortcuts="N" onClick={() => setOpen(true)} className={PHONE_ICON_ONLY}>
          <Plus aria-hidden strokeWidth={2.25} />
          <PhoneLabel>{label}</PhoneLabel>
          <ChevronDown aria-hidden className="-mr-0.5 max-medium:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {kinds.map((kind) => (
          <DropdownMenuItem key={kind.href} asChild>
            <Link href={kind.href}>{kind.label}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

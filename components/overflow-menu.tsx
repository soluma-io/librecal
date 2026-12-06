"use client";
import { EllipsisVertical } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** The ⋮ at the end of a bar: every action that does not open a sheet. 28 px, outlined. */
export function TopBarMenu({ label, children }: { label?: string; children: ReactNode }) {
  const t = useTranslations("common");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-bar" aria-label={label ?? t("moreActions")}><EllipsisVertical aria-hidden /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The ⋮ at the end of a row: the row's actions; the row itself opens its sheet or page. 28 px, ghost. */
export function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const t = useTranslations("common");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-bar" aria-label={t("moreActionsFor", { name: label })}><EllipsisVertical aria-hidden /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

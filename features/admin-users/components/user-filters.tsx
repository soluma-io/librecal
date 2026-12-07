"use client";

import { ListFilter } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** The Filter beside the users' search: role (Admin, Member) and status. Picking one goes to the first page. */
export function UserFilters({ role, status }: { role?: string; status?: string }) {
  const t = useTranslations("admin.users");
  const router = useRouter();
  const roles = [["", t("filters.anyRole")], ["admin", t("filters.admin")], ["user", t("filters.member")]] as const;
  const statuses = [["", t("filters.anyStatus")], ["active", t("filters.active")], ["disabled", t("filters.disabled")]] as const;
  const pathname = usePathname();
  const params = useSearchParams();
  const pick = (key: "role" | "status") => (value: string) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  };
  const active = Number(Boolean(role)) + Number(Boolean(status));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className="h-8 shrink-0 font-normal max-medium:h-10">
          <ListFilter aria-hidden />
          {t("filter")}{active > 0 && <span className="tabular-nums text-muted-foreground">{active}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuLabel>{t("filters.roleHeading")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={role ?? ""} onValueChange={pick("role")}>
          {roles.map(([value, label]) => (
            <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t("filters.statusHeading")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={status ?? ""} onValueChange={pick("status")}>
          {statuses.map(([value, label]) => (
            <DropdownMenuRadioItem key={value} value={value}>{label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

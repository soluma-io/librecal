"use client";

import { ListFilter } from "lucide-react";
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

const ROLES = [["", "Any role"], ["admin", "Administrators"], ["user", "Members"]] as const;
const STATUSES = [["", "Any status"], ["active", "Active"], ["disabled", "Disabled"]] as const;

/** The Filter beside the users' search: role and status. Picking one goes to the first page. */
export function UserFilters({ role, status }: { role?: string; status?: string }) {
  const router = useRouter();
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
          Filter{active > 0 && <span className="tabular-nums text-muted-foreground">{active}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuLabel>Role</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={role ?? ""} onValueChange={pick("role")}>
          {ROLES.map(([value, label]) => (
            <DropdownMenuRadioItem key={label} value={value}>{label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Status</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={status ?? ""} onValueChange={pick("status")}>
          {STATUSES.map(([value, label]) => (
            <DropdownMenuRadioItem key={label} value={value}>{label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

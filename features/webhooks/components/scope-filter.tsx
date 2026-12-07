"use client";

import { ListFilter } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment } from "react";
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

/** One choice of the scope filter: its `?scope=` value ("" for any) and its words. */
export type ScopeFilterOption = { value: string; label: string };

/**
 * The Filter beside the webhooks' search: a scope kind (Organization, Teams, People, Event
 * types), or one team, person or event type that has a webhook. Picking one changes `?scope=`.
 */
export function ScopeFilter({
  value,
  kinds,
  targets,
}: {
  value: string;
  kinds: ScopeFilterOption[];
  targets: { heading: string; options: ScopeFilterOption[] }[];
}) {
  const t = useTranslations("integrations.webhooks");
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const pick = (next: string) => {
    const query = new URLSearchParams(params);
    if (next) query.set("scope", next);
    else query.delete("scope");
    const qs = query.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className="h-8 shrink-0 font-normal max-medium:h-10">
          <ListFilter aria-hidden />
          {t("filter")}
          {value && <span className="tabular-nums text-muted-foreground">{1}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 min-w-52 overflow-y-auto">
        <DropdownMenuRadioGroup value={value} onValueChange={pick}>
          <DropdownMenuLabel>{t("filterHeading")}</DropdownMenuLabel>
          <DropdownMenuRadioItem value="">{t("anyScope")}</DropdownMenuRadioItem>
          {kinds.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
          {targets
            .filter((group) => group.options.length > 0)
            .map((group) => (
              <Fragment key={group.heading}>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{group.heading}</DropdownMenuLabel>
                {group.options.map((o) => (
                  <DropdownMenuRadioItem key={o.value} value={o.value}>
                    {o.label}
                  </DropdownMenuRadioItem>
                ))}
              </Fragment>
            ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

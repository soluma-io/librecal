"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConfigSearch } from "@/components/config-list";
import { Combobox } from "@/components/ui/combobox";
import { DatePicker } from "@/components/ui/date-picker";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AUDIT_ACTIONS, AUDIT_CATEGORIES, categoryOf } from "../actions";
import { type AuditFilter, auditFilterHref, parseAuditFilter } from "../filters";
import { ACTION_LABEL_KEYS, CATEGORY_LABEL_KEYS } from "../labels";

const ALL = "__all";

type Props = {
  filter: AuditFilter;
  people: readonly { id: string; label: string }[];
  path: string;
  keep?: Record<string, string>;
  weekStart: number;
};

/**
 * The audit log's filters: action (one action or a whole group), person, a date range in the
 * viewer's zone, and text in names and email addresses. Each change goes to the first page.
 */
export function AuditFilters({ filter, people, path, keep = {}, weekStart }: Props) {
  const t = useTranslations("audit.log");
  const router = useRouter();
  const go = (patch: Partial<AuditFilter>) => router.push(auditFilterHref(path, { ...filter, cursor: undefined, ...patch }, keep), { scroll: false });

  const actionValue = filter.category ? `${filter.category}.*` : (filter.action ?? ALL);
  const pickAction = (value: string) => {
    const parsed = value === ALL ? {} : parseAuditFilter({ action: value });
    go({ action: parsed.action, category: parsed.category });
  };
  const personOptions = [{ value: ALL, label: t("filters.anyPerson") }, ...people.map((p) => ({ value: p.id, label: p.label }))];
  const filtered = Boolean(filter.action || filter.category || filter.actor || filter.from || filter.to || filter.q || filter.targetType);

  return (
    // On a phone the filters fill the row: each one full width, the two dates half each.
    <div role="group" aria-label={t("filters.label")} data-filter-row className="grid grid-cols-2 gap-2 medium:flex medium:flex-wrap medium:items-center">
      <Select value={actionValue} onValueChange={pickAction}>
        <SelectTrigger aria-label={t("filters.action")} className="col-span-2 h-8 w-full max-medium:h-10 medium:w-56">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t("filters.anyAction")}</SelectItem>
          {AUDIT_CATEGORIES.map((category) => (
            <SelectGroup key={category}>
              <SelectItem value={`${category}.*`}>{t(`categories.${CATEGORY_LABEL_KEYS[category]}`)}</SelectItem>
              {AUDIT_ACTIONS.filter((a) => categoryOf(a) === category).map((action) => (
                <SelectItem key={action} value={action} className="pl-6">
                  {t(`actions.${ACTION_LABEL_KEYS[action]}`)}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      <Combobox
        aria-label={t("filters.person")}
        options={personOptions}
        value={filter.actor ?? ALL}
        onValueChange={(value) => go({ actor: value === ALL ? undefined : value })}
        searchPlaceholder={t("filters.searchPerson")}
        emptyText={t("filters.noPerson")}
        className="col-span-2 h-8 w-full max-medium:h-10 medium:w-56"
      />
      <DatePicker
        aria-label={t("filters.from")}
        placeholder={t("filters.from")}
        value={filter.from ?? ""}
        max={filter.to}
        clearable
        weekStartsOn={weekStart}
        onValueChange={(value) => go({ from: value || undefined })}
        className="h-8 w-full max-medium:h-10 medium:w-40"
      />
      <DatePicker
        aria-label={t("filters.to")}
        placeholder={t("filters.to")}
        value={filter.to ?? ""}
        min={filter.from}
        clearable
        weekStartsOn={weekStart}
        onValueChange={(value) => go({ to: value || undefined })}
        className="h-8 w-full max-medium:h-10 medium:w-40"
      />
      <div className="col-span-2 min-w-48 medium:flex-1">
        <ConfigSearch
          label={t("filters.search")}
          placeholder={t("filters.searchPlaceholder")}
          defaultValue={filter.q}
          hidden={{ ...keep, action: actionValue === ALL ? undefined : actionValue, actor: filter.actor, from: filter.from, to: filter.to, targetType: filter.targetType, targetId: filter.targetId }}
        />
      </div>
      {filtered && (
        <Link href={auditFilterHref(path, {}, keep)} scroll={false} className="col-span-2 flex h-8 items-center gap-1 rounded-md px-2 text-sm max-medium:h-10 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-3.5" aria-hidden />
          {t("filters.clear")}
        </Link>
      )}
    </div>
  );
}

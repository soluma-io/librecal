"use client";

import { CheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FIELD_TRIGGER_CLASS, FieldChevron } from "@/components/ui/select";
import { cn } from "@/lib/cn";

export type ComboboxOption = { value: string; label: string };

export type ComboboxProps = {
  id?: string;
  /** Submits the value through a hidden input for server-action forms. */
  name?: string;
  options: readonly ComboboxOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

/** Searchable select (Popover + Command) for long lists such as time zones. */
export function Combobox({
  id,
  name,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder: placeholderProp,
  searchPlaceholder: searchPlaceholderProp,
  emptyText: emptyTextProp,
  disabled,
  className,
  ...aria
}: ComboboxProps) {
  const t = useTranslations("ui.combobox");
  const placeholder = placeholderProp ?? t("select");
  const searchPlaceholder = searchPlaceholderProp ?? t("search");
  const emptyText = emptyTextProp ?? t("noResults");
  const [open, setOpen] = useState(false);
  const listId = useId();
  const [internal, setInternal] = useState(defaultValue ?? "");
  const current = value ?? internal;
  const selected = options.find((o) => o.value === current);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          disabled={disabled}
          data-slot="combobox-trigger"
          data-placeholder={selected ? undefined : ""}
          className={cn(FIELD_TRIGGER_CLASS, "h-8 w-full", className)}
          {...aria}
        >
          <span className="truncate">{selected?.label ?? placeholder}</span>
          <FieldChevron />
        </button>
      </PopoverTrigger>
      <PopoverContent id={listId} className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  // cmdk matches on `value`; include the label so both "Istanbul" and "Europe/Istanbul" hit.
                  value={`${option.value} ${option.label}`}
                  onSelect={() => {
                    if (value === undefined) setInternal(option.value);
                    onValueChange?.(option.value);
                    setOpen(false);
                  }}
                >
                  {option.label}
                  <CheckIcon className={cn("ml-auto", option.value === current ? "opacity-100" : "opacity-0")} aria-hidden />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
      {name && <input type="hidden" name={name} value={current} />}
    </Popover>
  );
}

/** Time zone options labelled the way the app always showed them ("America/New York"). */
/**
 * Time-zone options. `current` is the saved value: when it is an old alias the runtime no longer
 * lists (Asia/Calcutta for Asia/Kolkata), it is added so the field shows it instead of nothing.
 */
export const timeZoneOptions = (timeZones: readonly string[], current?: string | null): ComboboxOption[] =>
  (current && !timeZones.includes(current) ? [current, ...timeZones] : timeZones).map((tz) => ({
    value: tz,
    label: tz.replaceAll("_", " "),
  }));

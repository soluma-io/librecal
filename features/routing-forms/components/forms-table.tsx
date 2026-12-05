import Link from "next/link";
import { cn } from "@/lib/cn";
import { routeLabels, type Titles } from "../overview";
import type { FormListItem } from "../server/service";
import { AcceptingSwitch } from "./accepting-switch";
import { FormRowMenu } from "./delete-form-button";

/** The forms table's columns: form, routes to, responses in 30 days, accepting, ⋮. */
const COLS = "medium:grid medium:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_150px_80px_28px] medium:items-center medium:gap-3";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Ten bars, one per 3 days; empty buckets show as a short pale bar. */
function Sparkline({ values, label }: { values: readonly number[]; label: string }) {
  const max = Math.max(1, ...values);
  return (
    <div role="img" aria-label={label} className="flex h-5 items-end gap-[3px]">
      {values.map((v, i) => (
        <span
          // Positional buckets: the index is the identity.
          key={i}
          className={cn("w-1.5 rounded-[2px]", v > 0 ? "bg-highlight" : "bg-highlight-border")}
          style={{ height: `${Math.max(3, Math.round((v / max) * 18))}px` }}
        />
      ))}
    </div>
  );
}

function FormRow({ form, titles, trend, appUrl }: { form: FormListItem; titles: Titles; trend: readonly number[]; appUrl: string }) {
  const total = trend.reduce((a, b) => a + b, 0);
  const path = `/forms/${form.id}`;
  const meta = [plural(form.fields.length, "question"), form.teamName].filter(Boolean).join(" · ");
  return (
    <li className={cn("flex min-h-14 flex-col gap-2 border-b border-border px-2 py-2", COLS)}>
      <div className="flex min-w-0 flex-col">
        <Link href={`/routing-forms/${form.id}`} className="w-fit text-sm font-medium text-foreground underline-offset-4 hover:underline">
          {form.name}
        </Link>
        <span className="truncate text-xs text-muted-foreground" title={meta}>
          {meta}
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap gap-1.5">
        <span className="sr-only">Routes to:</span>
        {routeLabels(form, titles).map((label) => (
          <span key={label} className="inline-flex h-[22px] max-w-full items-center truncate rounded-full bg-muted px-2 text-xs font-medium text-foreground">
            {label}
          </span>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <span aria-hidden className="w-8 text-sm font-medium tabular-nums">
          {total}
        </span>
        <Sparkline values={trend} label={`${plural(total, "response")} in the last 30 days, in 3-day steps: ${trend.join(", ")}`} />
      </div>
      <div className="flex items-center justify-between gap-3 medium:block">
        <span className="text-sm text-muted-foreground medium:hidden">Accepting responses</span>
        <AcceptingSwitch formId={form.id} name={form.name} accepting={!form.disabled} />
      </div>
      <div className="flex justify-end">
        <FormRowMenu formId={form.id} name={form.name} url={`${appUrl}${path}`} />
      </div>
    </li>
  );
}

/** Every routing form the user manages, as a bare table (RTE-001). */
export function FormsTable({
  forms,
  titles,
  trend,
  appUrl,
}: {
  forms: readonly FormListItem[];
  titles: Titles;
  trend: Readonly<Record<string, number[]>>;
  appUrl: string;
}) {
  return (
    <section aria-label="Your routing forms">
      <div aria-hidden className={cn("hidden h-8 border-b border-border px-2 text-xs font-medium text-muted-foreground", COLS)}>
        <span>Form {forms.length}</span>
        <span>Routes to</span>
        <span>Responses · 30 days</span>
        <span>Accepting</span>
        <span />
      </div>
      <ul>
        {forms.map((form) => (
          <FormRow key={form.id} form={form} titles={titles} trend={trend[form.id] ?? []} appUrl={appUrl} />
        ))}
      </ul>
    </section>
  );
}

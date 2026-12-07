"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { ConfigField } from "@/components/config-fields";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { useServerText } from "@/lib/i18n/server-text-client";

/**
 * What a CSV import did: who was invited, who was skipped (already in the team) and which rows
 * could not be read or sent, each with its line in the file (line 0 is about the whole file).
 * `error` is a problem with the upload itself; nothing was sent then.
 */
export type CsvOutcome = {
  status: "idle" | "done" | "error";
  error?: "noFile" | "tooLarge" | "forbidden" | "notVerified" | "gone";
  invited: string[];
  skipped: { line: number; email: string; reason: string }[];
  errors: { line: number; email?: string; message: string }[];
};

const IDLE: CsvOutcome = { status: "idle", invited: [], skipped: [], errors: [] };

export type CsvAction = (prev: CsvOutcome, formData: FormData) => Promise<CsvOutcome>;

/**
 * The Invite sheet's CSV part: a file field and the one column it reads (email). The footer's
 * "Send invitations" submits it; the result lists what was invited, skipped and refused, by line.
 */
export function CsvInviteForm({ formId, upload }: { formId: string; upload: CsvAction }) {
  const t = useTranslations("teamMembers");
  const [outcome, action] = useActionState<CsvOutcome, FormData>(upload, IDLE);
  return (
    <form id={formId} action={action} className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("invite.csvIntro")}</p>
      <ConfigField name="invite-csv-file" label={t("invite.file")}>
        <Input id="invite-csv-file" name="file" type="file" accept=".csv,text/csv" required className="h-auto py-1.5" />
      </ConfigField>
      {outcome.status === "error" && outcome.error && (
        <Alert variant="destructive">
          <AlertDescription>{t(`csv.${outcome.error}`)}</AlertDescription>
        </Alert>
      )}
      {outcome.status === "done" && <CsvResult outcome={outcome} />}
    </form>
  );
}

function CsvResult({ outcome }: { outcome: CsvOutcome }) {
  const t = useTranslations("teamMembers.csv");
  const st = useServerText();
  const { invited, skipped, errors } = outcome;
  const where = (line: number) => (line > 0 ? t("line", { line }) : t("file"));
  if (!invited.length && !skipped.length && !errors.length) {
    return <p role="status" className="text-sm text-muted-foreground">{t("nothing")}</p>;
  }
  return (
    <section role="status" aria-label={[t("invited", { count: invited.length }), t("skipped", { count: skipped.length }), t("errors", { count: errors.length })].join(", ")} className="flex flex-col gap-3 text-sm">
      <p className="flex flex-wrap gap-x-3 gap-y-1 font-medium">
        <span>{t("invited", { count: invited.length })}</span>
        <span className="text-muted-foreground">{t("skipped", { count: skipped.length })}</span>
        <span className={errors.length ? "text-destructive" : "text-muted-foreground"}>{t("errors", { count: errors.length })}</span>
      </p>
      {invited.length > 0 && <p className="break-words text-xs text-muted-foreground">{invited.join(", ")}</p>}
      {skipped.length > 0 && (
        <ul className="flex flex-col gap-1">
          {skipped.map((s) => (
            <li key={`s${s.line}`} className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-2 text-xs">
              <span className="text-muted-foreground tabular-nums">{where(s.line)}</span>
              <span className="min-w-0 break-words">
                {s.email} · <span className="text-muted-foreground">{st(s.reason)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {errors.length > 0 && (
        <ul className="flex flex-col gap-1">
          {errors.map((e) => (
            <li key={`e${e.line}-${e.email ?? ""}`} className="grid grid-cols-[64px_minmax(0,1fr)] gap-x-2 text-xs">
              <span className="text-muted-foreground tabular-nums">{where(e.line)}</span>
              <span className="min-w-0 break-words text-destructive">
                {e.email ? `${e.email} · ` : ""}
                {st(e.message)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

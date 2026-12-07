"use client";

import { Download, Upload } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { TopBarMenu } from "@/components/overflow-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useServerText } from "@/lib/i18n/server-text-client";
import { exportAttributesCsvAction } from "../server/actions";

/** Hands the browser a file to save. */
function saveFile(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Import CSV (opens its sheet) and Export CSV (every member's values as a file, in the shape the
 * import reads), as items of a ⋮ menu. `AttributesMenu` draws them in a ⋮ of their own.
 */
export function AttributesCsvItems({ teamId, importHref, onError }: { teamId: string; importHref: string; onError: (message: string | null) => void }) {
  const t = useTranslations("attributes.menu");
  const st = useServerText();
  const [exporting, startExport] = useTransition();
  return (
    <>
      <DropdownMenuItem asChild>
        <Link href={importHref} scroll={false}>
          <Upload aria-hidden />
          {t("import")}
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={exporting}
        onSelect={() =>
          startExport(async () => {
            try {
              const result = await exportAttributesCsvAction(teamId);
              if (result.status === "success" && result.filename && result.csv !== undefined) {
                saveFile(result.filename, result.csv);
                onError(null);
              } else onError(st(result.message) ?? t("exportFailed"));
            } catch {
              onError(t("exportFailed"));
            }
          })
        }
      >
        <Download aria-hidden />
        {t("export")}
      </DropdownMenuItem>
    </>
  );
}

/** The Attributes tab's ⋮ in the top bar: Import CSV and Export CSV. */
export function AttributesMenu({ teamId, importHref }: { teamId: string; importHref: string }) {
  const t = useTranslations("attributes.menu");
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && (
        <p role="alert" className="max-w-48 truncate text-xs text-destructive" title={error}>
          {error}
        </p>
      )}
      <TopBarMenu label={t("label")}>
        <AttributesCsvItems teamId={teamId} importHref={importHref} onError={setError} />
      </TopBarMenu>
    </>
  );
}

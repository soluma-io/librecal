"use client";

import { RotateCcw, Upload } from "lucide-react";
import { useActionState, useTransition } from "react";
import { ConfigSection } from "@/components/config-page";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { cn } from "@/lib/cn";
import { ASSET_RULES } from "../assets";
import type { AssetKind } from "../defaults";
import { resetAssetAction, uploadAssetAction } from "../server/actions";

type AssetSlot = { kind: AssetKind; label: string; hint: string; url: string | null; dark?: boolean };

const ACCEPT: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg,.jpeg",
  "image/webp": ".webp",
  "image/x-icon": ".ico",
  "image/svg+xml": ".svg",
};

/**
 * One image (rule 13): a square preview, its name and helper line, Upload and Use default (icon
 * and word). Picking a file uploads it at once; Use default puts LibreCal's back. An error shows
 * under the row. No <form> of its own: the row sits inside the Identity tab's saving form.
 */
function AssetRow({ slot }: { slot: AssetSlot }) {
  const [uploadState, upload, uploading] = useActionState<ActionState, FormData>(uploadAssetAction, idle);
  const [resetState, reset, resetting] = useActionState<ActionState, FormData>(resetAssetAction, idle);
  const [, startTransition] = useTransition();
  const rule = ASSET_RULES[slot.kind];
  const message = uploadState.status === "error" ? uploadState.message : resetState.status === "error" ? resetState.message : undefined;
  const inputId = `asset-${slot.kind}`;
  const labelId = `asset-${slot.kind}-label`;
  const send = (dispatch: (data: FormData) => void, file?: File) => {
    const data = new FormData();
    data.set("kind", slot.kind);
    if (file) data.set("file", file);
    startTransition(() => dispatch(data));
  };
  return (
    <div data-invalid={message ? true : undefined} className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center gap-3">
        <div
          className={cn(
            "flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border",
            // The dark logo on the dark page background (the instance's own), whatever the current mode.
            slot.dark ? "dark bg-background" : "bg-muted/40",
          )}
        >
          {slot.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- preview of our own branding route
            <img src={slot.url} alt={`Current ${slot.label.toLowerCase()}`} className="max-h-14 max-w-14 object-contain" />
          ) : (
            <span className="text-xs text-muted-foreground">Default</span>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span id={labelId} className="text-sm font-medium">{slot.label}</span>
          <div className="flex flex-wrap gap-2">
            <input
              id={inputId}
              type="file"
              aria-labelledby={labelId}
              accept={rule.types.map((t) => ACCEPT[t]).join(",")}
              className="sr-only"
              tabIndex={-1}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                if (file) send(upload, file);
                e.currentTarget.value = "";
              }}
            />
            <Button type="button" variant="outline" className="h-7 font-normal" disabled={uploading} onClick={() => document.getElementById(inputId)?.click()}>
              {uploading ? <Spinner /> : <Upload aria-hidden />}
              Upload
            </Button>
            {slot.url && (
              <Button
                type="button"
                variant="outline"
                className="h-7 font-normal"
                disabled={resetting}
                aria-label={`Use the default ${slot.label.toLowerCase()}`}
                onClick={() => send(reset)}
              >
                {resetting ? <Spinner /> : <RotateCcw aria-hidden />}
                Use default
              </Button>
            )}
          </div>
          <span title={slot.hint} className="text-xs text-muted-foreground">
            {rule.types.map((t) => ACCEPT[t].split(",")[0].slice(1).toUpperCase()).join(", ")}, up to {rule.maxBytes / 1024} KB.
          </span>
        </div>
      </div>
      {message && <FieldError className="text-xs">{message}</FieldError>}
    </div>
  );
}

/** The logo and icons: one section, a row each; they save as soon as a file is picked. Stored in the database. */
export function AssetUploads({ slots }: { slots: AssetSlot[] }) {
  return (
    <ConfigSection
      id="images-heading"
      title="Logos and icons"
      description="Leave one on its default to use LibreCal's. The logo is fitted into 30 by 128 px in headers: crop it tight. The dark logo is optional; the home screen icon is a 180 by 180 PNG."
    >
      <div className="grid gap-4 medium:grid-cols-2">
        {slots.map((slot) => (
          <AssetRow key={slot.kind} slot={slot} />
        ))}
      </div>
    </ConfigSection>
  );
}

"use client";

import { Trash2, Upload } from "lucide-react";
import { useActionState, useRef } from "react";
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
 * One image (rule 13): a square preview, Upload and Remove (icon and word), a short helper line.
 * Picking a file uploads it at once; Remove puts the default back. An error shows under the image.
 */
function AssetSection({ slot }: { slot: AssetSlot }) {
  const [uploadState, upload, uploading] = useActionState<ActionState, FormData>(uploadAssetAction, idle);
  const [resetState, reset, resetting] = useActionState<ActionState, FormData>(resetAssetAction, idle);
  const formRef = useRef<HTMLFormElement>(null);
  const rule = ASSET_RULES[slot.kind];
  const message = uploadState.status === "error" ? uploadState.message : resetState.status === "error" ? resetState.message : undefined;
  const inputId = `asset-${slot.kind}`;
  const headingId = `asset-${slot.kind}-heading`;
  return (
    <ConfigSection id={headingId} title={slot.label} description={slot.hint}>
      <div className="flex items-center gap-4">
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
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <form ref={formRef} action={upload}>
              <input type="hidden" name="kind" value={slot.kind} />
              <input
                id={inputId}
                type="file"
                name="file"
                aria-labelledby={headingId}
                accept={rule.types.map((t) => ACCEPT[t]).join(",")}
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => e.currentTarget.files?.length && formRef.current?.requestSubmit()}
              />
              <Button type="button" variant="outline" className="h-7 font-normal" disabled={uploading} onClick={() => document.getElementById(inputId)?.click()}>
                {uploading ? <Spinner /> : <Upload aria-hidden />}
                Upload
              </Button>
            </form>
            {slot.url && (
              <form action={reset}>
                <input type="hidden" name="kind" value={slot.kind} />
                <Button type="submit" variant="outline" className="h-7 font-normal" disabled={resetting} aria-label={`Remove the ${slot.label.toLowerCase()}`}>
                  {resetting ? <Spinner /> : <Trash2 aria-hidden />}
                  Remove
                </Button>
              </form>
            )}
          </div>
          <span className="text-xs text-muted-foreground">
            {rule.types.map((t) => ACCEPT[t].split(",")[0].slice(1).toUpperCase()).join(", ")}, up to {rule.maxBytes / 1024} KB.
          </span>
        </div>
      </div>
      {message && <FieldError className="text-xs">{message}</FieldError>}
    </ConfigSection>
  );
}

/** The logo and icons, each its own section; they save as soon as a file is picked. Stored in the database. */
export function AssetUploads({ slots }: { slots: AssetSlot[] }) {
  return (
    <>
      {slots.map((slot) => (
        <AssetSection key={slot.kind} slot={slot} />
      ))}
    </>
  );
}

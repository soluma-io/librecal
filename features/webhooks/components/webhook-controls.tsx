"use client";

import { EllipsisVertical, Webhook } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useActionState, useOptimistic, useState, useTransition } from "react";
import { ShellSheet } from "@/components/shell/shell-sheet";
import { SheetAction } from "@/components/shell/sheet-shortcut";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useServerText } from "@/lib/i18n/server-text-client";
import type { WebhookActionState } from "../server/actions";
import { WebhookFields, type WebhookFieldsProps } from "./create-webhook-form";
import { SecretNotice } from "./secret-notice";

const initial: WebhookActionState = { status: "idle" };

function Message({ state }: { state: WebhookActionState }) {
  const serverText = useServerText();
  if (!state.message) return null;
  return (
    <Alert variant={state.status === "success" ? "success" : "destructive"}>
      <AlertDescription>{serverText(state.message)}</AlertDescription>
    </Alert>
  );
}

/** A server action already bound to one webhook (personal or team scope). */
export type BoundAction = (prev: WebhookActionState) => Promise<WebhookActionState>;
export type BoundFormAction = (prev: WebhookActionState, formData: FormData) => Promise<WebhookActionState>;

/** The list row's switch: pauses or resumes deliveries at once. */
export function ActiveSwitch({ url, active, action }: { url: string; active: boolean; action: (active: boolean) => Promise<void> }) {
  const t = useTranslations("automation.webhooks.list");
  const [optimistic, setOptimistic] = useOptimistic(active);
  const [pending, startTransition] = useTransition();
  return (
    <Switch
      checked={optimistic}
      disabled={pending}
      aria-label={t("sendTo", { url })}
      onCheckedChange={(next) =>
        startTransition(async () => {
          setOptimistic(next);
          await action(next);
        })
      }
    />
  );
}

/** A delivery row's ⋮ item: puts a finally failed delivery back in the queue (API-003). */
export function RetryItem({ deliveryId, retryable, redeliver }: { deliveryId: string; retryable: boolean; redeliver: (deliveryId: string) => Promise<void> }) {
  const t = useTranslations("automation.webhooks.log");
  const [, startTransition] = useTransition();
  return (
    <DropdownMenuItem disabled={!retryable} onSelect={() => startTransition(() => redeliver(deliveryId))}>
      {t("retry")}
    </DropdownMenuItem>
  );
}

export type WebhookSheetFrameProps = {
  hook: (NonNullable<WebhookFieldsProps["hook"]> & { id: string }) | null;
  eventTypes?: WebhookFieldsProps["eventTypes"];
  allowPrivate: boolean;
  closeHref: string;
  /** Creates (no hook) or saves the triggers of (a hook) the webhook. */
  save: BoundFormAction;
  roll?: BoundAction;
  ping?: BoundAction;
  remove?: () => Promise<void>;
};

type Confirm = "roll" | "delete" | null;

/**
 * The webhook sheet: its fields in the body, "Save" in the footer (runs on Mod+Enter) and the
 * hook's own actions (Send test, Roll secret, Delete) in the footer's ⋮. A new hook's signing
 * secret and a rolled one are shown once, in the body.
 */
export function WebhookSheetFrame({ hook, eventTypes, allowPrivate, closeHref, save, roll, ping, remove }: WebhookSheetFrameProps) {
  const t = useTranslations("automation.webhooks.sheet");
  const router = useRouter();
  const [state, saveAction, saving] = useActionState<WebhookActionState, FormData>(save, initial);
  const [rollState, rollAction, rolling] = useActionState<WebhookActionState>(roll ?? (async () => initial), initial);
  const [pingState, pingAction, pinging] = useActionState<WebhookActionState>(ping ?? (async () => initial), initial);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [removing, startRemove] = useTransition();
  const [, startRun] = useTransition();
  const created = !hook && state.status === "success";
  const busy = rolling || pinging || removing;

  const menu = hook && (
    <>
      {/* Non-modal: the menu hands focus over to the dialog it opens. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon-bar" aria-label={t("moreActions")}>
            {busy ? <Spinner /> : <EllipsisVertical aria-hidden />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem disabled={!ping} onSelect={() => startRun(() => pingAction())}>
            {t("sendTest")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!roll} onSelect={() => setConfirm("roll")}>
            {t("rollItem")}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" disabled={!remove} onSelect={() => setConfirm("delete")}>
            {t("deleteItem")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirm === "roll"} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("rollTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("rollBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => startRun(() => rollAction())}>
              {t("roll")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirm === "delete"} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription className="break-all">{t("deleteBody", { url: hook.url })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                startRemove(async () => {
                  await remove?.();
                  router.replace(closeHref, { scroll: false });
                })
              }
            >
              {t("delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return (
    <ShellSheet
      icon={Webhook}
      title={hook?.url ?? t("newTitle")}
      closeHref={closeHref}
      footer={{
        menu,
        action: created ? (
          <SheetAction type="button" onClick={() => router.replace(closeHref, { scroll: false })}>
            {t("done")}
          </SheetAction>
        ) : (
          <SheetAction form="webhook-form">{t("save")}</SheetAction>
        ),
      }}
    >
      <div className="flex flex-col gap-4">
        {created ? (
          <>
            <Message state={state} />
            {state.secret && <SecretNotice secret={state.secret} />}
          </>
        ) : (
          <>
            <form id="webhook-form" action={saveAction} onSubmit={(e) => saving && e.preventDefault()} className="flex flex-col gap-4">
              <WebhookFields hook={hook} eventTypes={eventTypes} allowPrivate={allowPrivate} errors={state.fieldErrors ?? {}} />
            </form>
            <Message state={state} />
          </>
        )}
        <Message state={pingState} />
        <Message state={rollState} />
        {rollState.secret && <SecretNotice secret={rollState.secret} />}
      </div>
    </ShellSheet>
  );
}

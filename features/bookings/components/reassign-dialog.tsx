"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { type ActionState, idle } from "@/lib/actions";
import { useServerText } from "@/lib/i18n/server-text-client";
import { loadReassignCandidates, reassignAction } from "../server/reassign-actions";
import type { ReassignCandidate } from "../server/reassign";

/** The action's "Pick automatically" choice. */
const AUTO = "__auto";

/**
 * Moves a round-robin booking to another host of its event type who is in the team (TEAM-011): one the
 * person picks, if free then, or the one the round robin would pick. The server checks who may.
 */
export function ReassignDialog({
  bookingId,
  open,
  onOpenChange,
  onSent,
}: {
  bookingId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: (message: string) => void;
}) {
  const t = useTranslations("bookings.reassignDialog");
  const st = useServerText();
  const [candidates, setCandidates] = useState<ReassignCandidate[] | null>(null);
  const [to, setTo] = useState(AUTO);
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, formData) => {
    const result = await reassignAction(prev, formData);
    if (result.status === "success") {
      onOpenChange(false);
      onSent(st(result.message) ?? "");
    }
    return result;
  }, idle);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void loadReassignCandidates(bookingId).then((found) => live && setCandidates(found));
    return () => {
      live = false;
    };
  }, [open, bookingId]);

  const selectId = `reassign-to-${bookingId}`;
  const reasonId = `reassign-reason-${bookingId}`;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <form action={action} className="flex flex-col gap-4">
          <input type="hidden" name="bookingId" value={bookingId} />
          <input type="hidden" name="toUserId" value={to} />
          <div className="flex flex-col gap-2">
            <Label htmlFor={selectId}>{t("hostLabel")}</Label>
            <Select value={to} onValueChange={setTo}>
              <SelectTrigger id={selectId} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={AUTO}>{t("auto")}</SelectItem>
                {candidates?.map((c) => (
                  <SelectItem key={c.userId} value={c.userId} disabled={!c.free}>
                    {c.free ? c.name : t("busy", { name: c.name })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {candidates?.length === 0 && <p className="text-xs text-muted-foreground">{t("noOthers")}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={reasonId}>{t("reasonLabel")}</Label>
            <Input id={reasonId} name="reason" maxLength={500} />
          </div>
          {state.status === "error" && (
            <Alert variant="destructive">
              <AlertDescription>{st(state.message)}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("back")}</AlertDialogCancel>
            <Button type="submit" disabled={pending || candidates?.length === 0}>
              {pending && <Spinner />}
              {t("submit")}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

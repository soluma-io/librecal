import { Check } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { TimeZoneStep } from "./time-zone-step";

export type SetupStep = { id: "email" | "username" | "timeZone" | "eventType" | "calendar"; done: boolean; description?: string };

const TITLES = {
  email: "setup.step.email",
  username: "setup.step.username",
  timeZone: "setup.step.timeZone",
  eventType: "setup.step.eventType",
  calendar: "setup.step.calendar",
} as const satisfies Record<SetupStep["id"], string>;

const ACTIONS = {
  username: { href: "/settings/profile", message: "setup.action.username" },
  eventType: { href: "/event-types/new", message: "setup.action.eventType" },
  calendar: { href: "/settings/calendars", message: "setup.action.calendar" },
} as const;

const ROW_CLASS = "flex min-h-12 items-center gap-3 border-b border-border px-2 py-2";

function CheckMark({ done }: { done: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", done ? "border-transparent bg-success text-success-foreground" : "border-border")}
    >
      {done && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}

function StepRow({ step }: { step: SetupStep }) {
  const t = useTranslations("shell.home");
  if (step.done)
    return (
      <li className={ROW_CLASS}>
        <CheckMark done />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{t(TITLES[step.id])}</span>
        <span className="text-xs text-muted-foreground">{t("setup.done")}</span>
      </li>
    );

  const action = step.id === "username" || step.id === "eventType" || step.id === "calendar" ? ACTIONS[step.id] : undefined;
  return (
    <li className={ROW_CLASS}>
      <CheckMark done={false} />
      {step.id === "timeZone" ? (
        <TimeZoneStep />
      ) : (
        <>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">{t(TITLES[step.id])}</span>
            {step.description && <span className="text-xs text-muted-foreground">{step.description}</span>}
          </div>
          {action && (
            <Button asChild variant="outline" className="shrink-0">
              <Link href={action.href}>{t(action.message)}</Link>
            </Button>
          )}
        </>
      )}
    </li>
  );
}

/** The first-run checklist: a row per step with its state, a quiet hint and a link to where it is done. */
export function SetupCard({ steps, firstName, stepsLeft }: { steps: SetupStep[]; firstName: string; stepsLeft: string }) {
  const t = useTranslations("shell.home");
  const done = steps.filter((s) => s.done).length;
  return (
    <section aria-labelledby="setup-title" className="flex flex-col">
      <h2 id="setup-title" className="text-sm font-semibold">
        {t("setup.welcome", { firstName })}
      </h2>
      <p className="text-xs text-muted-foreground">{stepsLeft}</p>
      <div className="flex h-8 items-center justify-between text-xs font-medium text-muted-foreground">
        <h3>{t("setup.title")}</h3>
        <span className="tabular-nums">
          {t("setup.progress", { done, total: steps.length })}
        </span>
      </div>
      <ol aria-label={t("setup.title")} className="border-t border-border">
        {steps.map((step) => (
          <StepRow key={step.id} step={step} />
        ))}
      </ol>
    </section>
  );
}

/** A quiet line in place of the list while there is nothing today or tomorrow. */
export function EmptyBookings() {
  const t = useTranslations("shell.home");
  return (
    <p role="status" className="py-2 text-xs text-muted-foreground">
      {t("upcoming.empty")}
    </p>
  );
}

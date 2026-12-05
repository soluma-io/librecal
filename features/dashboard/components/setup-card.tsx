import { Check } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { TimeZoneStep } from "./time-zone-step";

export type SetupStep = { id: "email" | "username" | "timeZone" | "eventType" | "calendar"; done: boolean; description?: string };

const TITLES: Record<SetupStep["id"], string> = {
  email: "Verify your email address",
  username: "Choose a username for your booking page",
  timeZone: "Set your time zone",
  eventType: "Create your first event type",
  calendar: "Connect a calendar",
};

const ACTIONS: Partial<Record<SetupStep["id"], { href: string; label: string }>> = {
  username: { href: "/settings/profile", label: "Choose username" },
  eventType: { href: "/event-types/new", label: "Create event type" },
  calendar: { href: "/settings/calendars", label: "Connect a calendar" },
};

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
  if (step.done)
    return (
      <li className={ROW_CLASS}>
        <CheckMark done />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{TITLES[step.id]}</span>
        <span className="text-xs text-muted-foreground">Done</span>
      </li>
    );

  const action = ACTIONS[step.id];
  return (
    <li className={ROW_CLASS}>
      <CheckMark done={false} />
      {step.id === "timeZone" ? (
        <TimeZoneStep />
      ) : (
        <>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="font-medium">{TITLES[step.id]}</span>
            {step.description && <span className="text-xs text-muted-foreground">{step.description}</span>}
          </div>
          {action && (
            <Button asChild variant="outline" className="shrink-0">
              <Link href={action.href}>{action.label}</Link>
            </Button>
          )}
        </>
      )}
    </li>
  );
}

/** The first-run checklist: a row per step with its state, a quiet hint and a link to where it is done. */
export function SetupCard({ steps, firstName, stepsLeft }: { steps: SetupStep[]; firstName: string; stepsLeft: string }) {
  const done = steps.filter((s) => s.done).length;
  return (
    <section aria-labelledby="setup-title" className="flex flex-col">
      <h2 id="setup-title" className="text-sm font-semibold">
        Welcome, {firstName}
      </h2>
      <p className="text-xs text-muted-foreground">{stepsLeft}</p>
      <div className="flex h-8 items-center justify-between text-xs font-medium text-muted-foreground">
        <h3>Get set up</h3>
        <span className="tabular-nums">
          {done} of {steps.length} done
        </span>
      </div>
      <ol aria-label="Get set up" className="border-t border-border">
        {steps.map((step) => (
          <StepRow key={step.id} step={step} />
        ))}
      </ol>
    </section>
  );
}

/** A quiet line in place of the list while there is nothing today or tomorrow. */
export function EmptyBookings() {
  return (
    <p role="status" className="py-2 text-xs text-muted-foreground">
      No bookings today or tomorrow. When someone books a time, it appears here.
    </p>
  );
}

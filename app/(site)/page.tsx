import Link from "next/link";
import { redirect } from "next/navigation";
import { AppTile } from "@/components/brand/logo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { getInstanceSettings } from "@/features/instance/server/service";
import { getSession } from "@/lib/auth/session";

export default async function HomePage({ searchParams }: PageProps<"/">) {
  if (await getSession()) redirect("/dashboard");
  const [{ deleted }, settings] = await Promise.all([searchParams, getInstanceSettings(getDb())]);
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 bg-muted px-4 py-12 text-center">
      {deleted && (
        <Alert className="w-auto">
          <AlertDescription>Your account and its data were deleted.</AlertDescription>
        </Alert>
      )}
      <div className="flex w-full max-w-[560px] flex-col items-center gap-4 rounded-xl border border-border bg-card p-6">
        <AppTile />
        <h1 data-type-exception className="text-xl font-semibold">{settings.landingHeadline}</h1>
        <p className="whitespace-pre-line text-muted-foreground">{settings.landingBody}</p>
      <div className="flex gap-2 pt-2">
        <Button asChild size="lg">
          <Link href="/signup">Get started</Link>
        </Button>
        <Button asChild variant="outline" size="lg">
          <Link href="/login">Sign in</Link>
        </Button>
      </div>
      </div>
    </main>
  );
}

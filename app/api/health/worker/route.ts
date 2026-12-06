import { getDb } from "@/db/client";
import { workerCheck } from "@/lib/health";

export const dynamic = "force-dynamic";

/**
 * Worker health (NFR-010): 200 while a worker wrote its heartbeat in the last two minutes, 503
 * otherwise. Point an uptime monitor here to hear when mail and webhooks stop going out.
 */
export async function GET() {
  const worker = await workerCheck(getDb());
  return Response.json(
    { status: worker.ok ? "ok" : "unavailable", worker },
    { status: worker.ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}

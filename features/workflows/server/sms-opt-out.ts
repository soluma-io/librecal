import { eq } from "drizzle-orm";
import type { DbOrTx } from "@/db/client";
import { smsOptOut } from "@/db/schema";

const STOP = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);
const START = new Set(["START", "UNSTOP", "YES"]);

/** The opt-out keyword a reply means: the whole trimmed message, case-insensitive. */
export function inboundKeyword(body: string): "stop" | "start" | null {
  const word = body.trim().toUpperCase();
  if (STOP.has(word)) return "stop";
  if (START.has(word)) return "start";
  return null;
}

export async function isOptedOut(db: DbOrTx, phone: string): Promise<boolean> {
  const [row] = await db.select({ phone: smsOptOut.phone }).from(smsOptOut).where(eq(smsOptOut.phone, phone)).limit(1);
  return Boolean(row);
}

export async function recordOptOut(db: DbOrTx, phone: string, source: "inbound" | "provider"): Promise<void> {
  await db.insert(smsOptOut).values({ phone, source }).onConflictDoNothing();
}

export async function clearOptOut(db: DbOrTx, phone: string): Promise<void> {
  await db.delete(smsOptOut).where(eq(smsOptOut.phone, phone));
}

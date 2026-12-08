import { requestAuditSource } from "@/features/audit/server/request";
import { sessionActor, type TeamActor } from "./actor";

/** The signed-in person as a team actor, with the request's audit source (ADM-010). */
export async function audited(user: Parameters<typeof sessionActor>[0] & { name?: string | null; email?: string | null }): Promise<TeamActor> {
  return { ...sessionActor(user), source: await requestAuditSource(user) };
}

import { z } from "zod";
import { getOwnerDb } from "@/db/client";
import { errorResponse, json, notFound, organizationIdParam, parseBody, refusePlatformRequest } from "@/features/platform/server/http";
import { getOrganization, ORGANIZATION_STATUSES, updateOrganization } from "@/features/platform/server/organizations";
import { platformDeps } from "@/features/platform/server/runtime";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { domainDirectory } from "@/lib/tenant/domains";

export const dynamic = "force-dynamic";

const limit = z.number().int().min(0).max(1_000_000).nullable().optional();

const patchSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    plan: z.string().max(100).nullable().optional(),
    offer: z.string().min(1).max(32).nullable().optional(),
    seatLimit: limit,
    smsDailyLimit: limit,
    customDomains: z.boolean().nullable().optional(),
    status: z.enum(ORGANIZATION_STATUSES).optional(),
  })
  .strict();

/** GET /api/platform/v1/organizations/{id}. */
export async function GET(request: Request, ctx: RouteContext<"/api/platform/v1/organizations/[id]">) {
  const refused = refusePlatformRequest(request);
  if (refused) return refused;
  const id = organizationIdParam((await ctx.params).id);
  const organization = id ? await getOrganization(getOwnerDb(), id, getEnv().platform) : null;
  return organization ? json(organization) : notFound();
}

/**
 * PATCH /api/platform/v1/organizations/{id}: name, offer, plan, limits or status. A new offer
 * keeps the organization's hosts (add the new base domain's host as a step of its own). A suspended or cancelled
 * organization keeps its data and serves nobody until it is active again.
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/platform/v1/organizations/[id]">) {
  const refused = refusePlatformRequest(request);
  if (refused) return refused;
  const id = organizationIdParam((await ctx.params).id);
  if (!id) return notFound();
  const body = await parseBody(request, patchSchema);
  if (!body.ok) return body.response;
  try {
    const { view, previousStatus } = await updateOrganization(getOwnerDb(), id, body.data, platformDeps());
    // This process serves (or stops serving) the organization at once; other processes within a minute.
    if (view.status !== previousStatus || body.data.customDomains === false) domainDirectory().clear();
    logger.info("platform.organization_updated", { organizationId: id, keys: Object.keys(body.data).sort(), status: view.status });
    return json(view);
  } catch (error) {
    const response = errorResponse(error);
    if (response) return response;
    throw error;
  }
}

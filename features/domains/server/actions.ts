"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { getOwnerDb } from "@/db/client";
import { requireOrganization } from "@/db/tenant";
import { actorLabel } from "@/features/audit/server/record";
import { type ActionState, parsePayload } from "@/lib/actions";
import { requireAdminAction } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { clientIp } from "@/lib/security/public-limits";
import { type CheckResult, resolverTxtLookup } from "@/lib/tenant/dns";
import { domainDirectory } from "@/lib/tenant/domains";
import { isMultiTenant } from "@/lib/tenant/mode";
import { baseDomainsOf } from "@/lib/tenant/offers";
import { addCustomDomain, type DomainActor, domainRefusal, removeCustomDomain, setPrimaryDomain, verifyCustomDomain } from "./service";

/**
 * Settings > General > Domains (ADR-0023, Stage 7): an organization's administrator adds, verifies,
 * removes and picks the primary of its domains. Each action re-checks the admin role and works on
 * the organization of the request's host; `organization_domain` is server-wide, so the service
 * writes it on the owner's connection with that organization named. Only on a server with several
 * organizations: a server with one has no domains to manage.
 */

export type DomainActionState = ActionState & { host?: string; result?: CheckResult };

const FORBIDDEN: DomainActionState = { status: "error", message: "Only admins can manage domains." };

const hostInput = z.object({ host: z.string().trim().min(1).max(300) });

type Admin = NonNullable<Awaited<ReturnType<typeof requireAdminAction>>>;

async function context(): Promise<{ admin: Admin; organizationId: string; who: DomainActor } | null> {
  if (!isMultiTenant()) return null;
  const admin = await requireAdminAction();
  if (!admin) return null;
  const h = await headers();
  const ip = clientIp(h);
  return {
    admin,
    organizationId: await requireOrganization(),
    who: { actor: { id: admin.id, label: actorLabel(admin) }, ip: ip === "unknown" ? null : ip, userAgent: h.get("user-agent") },
  };
}

/** A refusal the admin reads (translated on the client), or the error rethrown. */
function refused(error: unknown, field?: string): DomainActionState {
  const refusal = domainRefusal(error);
  if (!refusal) throw error;
  return { status: "error", message: refusal.message, ...(field && { fieldErrors: { [field]: refusal.message } }) };
}

const hostOf = (formData: FormData) => hostInput.safeParse({ host: formData.get("host") });

export async function addDomainAction(_prev: DomainActionState, formData: FormData): Promise<DomainActionState> {
  const ctx = await context();
  if (!ctx) return FORBIDDEN;
  const parsed = parsePayload(formData, hostInput);
  if (!parsed.ok) return parsed.state;
  const env = getEnv();
  try {
    const domain = await addCustomDomain(getOwnerDb(), {
      organizationId: ctx.organizationId,
      host: parsed.data.host,
      server: { appUrl: env.APP_URL, baseDomains: baseDomainsOf(env.platform) },
      ...ctx.who,
    });
    logger.info("domains.added", { organizationId: ctx.organizationId, host: domain.host, actorId: ctx.admin.id });
    return { status: "success", message: "Domain added. Add the DNS records, then verify it.", host: domain.host };
  } catch (error) {
    return refused(error, "host");
  }
}

export async function verifyDomainAction(_prev: DomainActionState, formData: FormData): Promise<DomainActionState> {
  const ctx = await context();
  if (!ctx) return FORBIDDEN;
  const parsed = hostOf(formData);
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  try {
    const { result, domain } = await verifyCustomDomain(getOwnerDb(), {
      organizationId: ctx.organizationId,
      host: parsed.data.host,
      lookup: resolverTxtLookup(getEnv().DOMAIN_DNS_SERVERS),
      ...ctx.who,
    });
    if (result === "ok") domainDirectory().clear();
    logger.info("domains.checked", { organizationId: ctx.organizationId, host: domain.host, result });
    const message =
      result === "ok"
        ? "The domain is verified."
        : domain.serving && result !== "error"
          ? "The TXT record is gone or changed. The domain still serves for now; put the record back before the grace period ends."
          : result === "missing"
          ? "No TXT record was found yet. DNS changes can take a while to show; try again later."
          : result === "mismatch"
            ? "The TXT record holds a different value. Copy the value shown here exactly."
            : "The DNS lookup failed. Try again in a few minutes.";
    return { status: result === "ok" ? "success" : "error", message, host: domain.host, result };
  } catch (error) {
    return refused(error);
  }
}

export async function removeDomainAction(_prev: DomainActionState, formData: FormData): Promise<DomainActionState> {
  const ctx = await context();
  if (!ctx) return FORBIDDEN;
  const parsed = hostOf(formData);
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  try {
    await removeCustomDomain(getOwnerDb(), { organizationId: ctx.organizationId, host: parsed.data.host, ...ctx.who });
    domainDirectory().clear();
    logger.info("domains.removed", { organizationId: ctx.organizationId, host: parsed.data.host, actorId: ctx.admin.id });
    return { status: "success", message: "Domain removed." };
  } catch (error) {
    return refused(error);
  }
}

export async function makePrimaryDomainAction(_prev: DomainActionState, formData: FormData): Promise<DomainActionState> {
  const ctx = await context();
  if (!ctx) return FORBIDDEN;
  const parsed = hostOf(formData);
  if (!parsed.success) return { status: "error", message: "Invalid request." };
  try {
    await setPrimaryDomain(getOwnerDb(), { organizationId: ctx.organizationId, host: parsed.data.host, ...ctx.who });
    domainDirectory().clear();
    logger.info("domains.primary_changed", { organizationId: ctx.organizationId, host: parsed.data.host, actorId: ctx.admin.id });
    return { status: "success", message: "Primary domain changed." };
  } catch (error) {
    return refused(error);
  }
}

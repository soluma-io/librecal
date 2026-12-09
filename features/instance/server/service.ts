import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Database, DbOrTx } from "@/db/client";
import { instanceAsset, instanceSettings } from "@/db/schema";
import { recordAudit } from "@/features/audit/server/record";
import { type AuditSource, sourceFields } from "@/features/audit/server/source";
import type { SignupMode } from "@/lib/auth/policy";
import { matchLocale } from "@/lib/i18n/resolve";
import { organizationCacheKey } from "@/db/tenant";
import { TtlCache } from "@/lib/ttl-cache";
import type { ImageMime } from "../assets";
import { changedSettingKeys } from "../changes";
import { type AssetKind, DEFAULT_SETTINGS, type Radius, type ResolvedSettings, type ThemeChoice } from "../defaults";
import type { BrandingInput, EmailInput, PlatformInput, SecurityInput, ThemeInput } from "../schemas";

export type SettingsPatch = Partial<BrandingInput & ThemeInput & EmailInput & PlatformInput & SecurityInput>;

/** Reads the settings row and asset hashes and applies the defaults. Uncached; see getInstanceSettings. */
export async function loadInstanceSettings(db: Database): Promise<ResolvedSettings> {
  const [[row], assets] = await Promise.all([
    db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)),
    db.select({ kind: instanceAsset.kind, sha256: instanceAsset.sha256, mimeType: instanceAsset.mimeType }).from(instanceAsset),
  ]);
  const d = DEFAULT_SETTINGS;
  return {
    appName: row?.appName ?? d.appName,
    description: row?.description ?? d.description,
    hidePoweredBy: row?.hidePoweredBy ?? d.hidePoweredBy,
    hideSourceLink: row?.hideSourceLink ?? d.hideSourceLink,
    theme: row?.theme ?? d.theme,
    radius: (row?.radius as Radius | null) ?? d.radius,
    defaultTheme: (row?.defaultTheme as ThemeChoice | null) ?? d.defaultTheme,
    emailFooterText: row?.emailFooterText ?? d.emailFooterText,
    emailButtonColor: row?.emailButtonColor ?? d.emailButtonColor,
    signupMode: (row?.signupMode as SignupMode | null) ?? d.signupMode,
    landingHeadline: row?.landingHeadline ?? d.landingHeadline,
    landingBody: row?.landingBody ?? d.landingBody,
    loginMessage: row?.loginMessage ?? d.loginMessage,
    oauthGoogleHidden: row?.oauthGoogleHidden ?? d.oauthGoogleHidden,
    oauthMicrosoftHidden: row?.oauthMicrosoftHidden ?? d.oauthMicrosoftHidden,
    defaultTimeZone: row?.defaultTimeZone ?? d.defaultTimeZone,
    defaultWeekStart: row?.defaultWeekStart ?? d.defaultWeekStart,
    defaultTimeFormat: row?.defaultTimeFormat ?? d.defaultTimeFormat,
    defaultLocale: matchLocale(row?.defaultLocale) ?? d.defaultLocale,
    requireTwoFactor: row?.requireTwoFactor ?? d.requireTwoFactor,
    assets: Object.fromEntries(assets.map((a) => [a.kind, { sha256: a.sha256, mimeType: a.mimeType }])),
  };
}

/**
 * Settings are read on every page render, so each process caches them briefly (the same pattern
 * as the public booking context). Saves clear this process's cache at once; other replicas
 * catch up within the TTL.
 */
export const INSTANCE_SETTINGS_TTL_MS = 15_000;

const globalCaches = globalThis as typeof globalThis & { __meetpadInstanceSettingsCache?: TtlCache<ResolvedSettings> };
const cache = (globalCaches.__meetpadInstanceSettingsCache ??= new TtlCache<ResolvedSettings>(INSTANCE_SETTINGS_TTL_MS, 1000));

/** The current organization's settings (ADR-0023: one cache entry per organization). */
export async function getInstanceSettings(db: Database): Promise<ResolvedSettings> {
  return cache.get(await organizationCacheKey("settings"), () => loadInstanceSettings(db));
}

export function invalidateInstanceSettings(): void {
  cache.clear();
}

/** Who changed the settings and from where, and which part of Administration they saved (ADM-010). */
export type SettingsAudit = { section: string; source?: AuditSource };

const settingsSource = (actorId: string | null, audit?: SettingsAudit): AuditSource => audit?.source ?? { actor: actorId ? { id: actorId } : null };

/**
 * Upserts the single settings row; only the given fields change. The audit log records which
 * keys changed (never their values), in the same transaction; a save that changed nothing records nothing.
 */
export async function updateInstanceSettings(db: Database, patch: SettingsPatch, actorId: string, audit?: SettingsAudit): Promise<void> {
  const values = { ...patch, updatedAt: new Date(), updatedBy: actorId };
  await db.transaction(async (tx) => {
    const [stored] = await tx.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).for("update");
    await tx
      .insert(instanceSettings)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: [instanceSettings.organizationId, instanceSettings.id], set: values });
    const keys = changedSettingKeys(stored, patch);
    if (keys.length) {
      await recordAudit(tx, {
        action: "instance.settings_changed",
        ...sourceFields(settingsSource(actorId, audit)),
        target: { type: "instance", id: "settings" },
        data: { section: audit?.section ?? "settings", keys },
      });
    }
  });
  invalidateInstanceSettings();
}

const recordAssetChange = (db: DbOrTx, kind: AssetKind, source?: AuditSource) =>
  recordAudit(db, {
    action: "instance.settings_changed",
    ...sourceFields(source),
    target: { type: "instance", id: "settings" },
    data: { section: "assets", keys: [kind] },
  });

export async function putAsset(db: Database, kind: AssetKind, bytes: Uint8Array, mimeType: ImageMime, source?: AuditSource): Promise<string> {
  const buffer = Buffer.from(bytes);
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const values = { bytes: buffer, mimeType, sha256, sizeBytes: buffer.byteLength, updatedAt: new Date() };
  await db.transaction(async (tx) => {
    await tx.insert(instanceAsset).values({ kind, ...values }).onConflictDoUpdate({ target: [instanceAsset.organizationId, instanceAsset.kind], set: values });
    await recordAssetChange(tx, kind, source);
  });
  invalidateInstanceSettings();
  return sha256;
}

export async function deleteAsset(db: Database, kind: AssetKind, source?: AuditSource): Promise<void> {
  await db.transaction(async (tx) => {
    const deleted = await tx.delete(instanceAsset).where(eq(instanceAsset.kind, kind)).returning({ kind: instanceAsset.kind });
    if (deleted.length) await recordAssetChange(tx, kind, source);
  });
  invalidateInstanceSettings();
}

export async function getAsset(db: Database, kind: AssetKind): Promise<{ bytes: Buffer; mimeType: string; sha256: string } | null> {
  const [row] = await db
    .select({ bytes: instanceAsset.bytes, mimeType: instanceAsset.mimeType, sha256: instanceAsset.sha256 })
    .from(instanceAsset)
    .where(eq(instanceAsset.kind, kind));
  return row ?? null;
}

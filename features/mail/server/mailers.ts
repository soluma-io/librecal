import { eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { organization, smtpOverride } from "@/db/schema";
import { type Cipher, sha256 } from "@/lib/crypto/encryption";
import { type ClosableMailer, createSmtpTransport, type Mailer, type SmtpSettings } from "@/lib/email/transport";
import { openSmtpOverride } from "./smtp-override";

/** What an email job sends with: the transport, the configured sender, and what names the sender. */
export type MailSender = {
  mailer: Mailer;
  /** SMTP_FROM, or the organization's own sender. */
  from: string;
  multiTenant?: boolean;
  /** Set when the organization sends through the shared SMTP on a server with several. */
  organizationName?: string;
};

export type TransportFactory = (settings: SmtpSettings) => ClosableMailer;

/**
 * How long a process keeps an organization's sender before reading it again, so a change made by
 * `cli set-smtp` (in another process) is seen within this time.
 */
export const ORGANIZATION_MAILER_TTL_MS = 30_000;

type Own = { hash: string; mailer: ClosableMailer; from: string };
type Entry = { readAt: number; organizationName?: string; from: string; own?: Own };

/**
 * The sender of each organization on a server with several (ADR-0023, Stage 4): its own SMTP
 * server when the operator set one (`smtp_override`), else the shared one with its name and its
 * offer's sender (PLATFORM_SENDERS, 0.34; SMTP_FROM when its offer has none). Each
 * organization's transport is built once and kept while its sealed settings stay the same; a
 * changed or removed row closes the old transport. A stored value that doesn't open throws, so
 * the job fails and retries visibly instead of going out through the shared server under the
 * wrong identity.
 */
export function createOrganizationMailers(deps: {
  db: Database;
  cipher: Cipher;
  /** The shared transport and SMTP_FROM. */
  mailer: Mailer;
  from: string;
  /** The sender on the shared transport of an organization with this offer; default `from`. */
  senderFor?: (offer: string | null) => string;
  createTransport?: TransportFactory;
  ttlMs?: number;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  const ttlMs = deps.ttlMs ?? ORGANIZATION_MAILER_TTL_MS;
  const createTransport = deps.createTransport ?? createSmtpTransport;
  const entries = new Map<string, Entry>();
  const loading = new Map<string, Promise<Entry>>();

  async function read(organizationId: string): Promise<Entry> {
    const [row] = await deps.db
      .select({ name: organization.name, offer: organization.offer, sealed: smtpOverride.settingsSealed })
      .from(organization)
      .leftJoin(smtpOverride, eq(smtpOverride.organizationId, organization.id))
      .where(eq(organization.id, organizationId))
      .limit(1);
    const previous = entries.get(organizationId)?.own;
    let own: Own | undefined;
    if (row?.sealed) {
      const hash = sha256(row.sealed);
      if (previous?.hash === hash) own = previous;
      else {
        const settings = openSmtpOverride(deps.cipher, organizationId, row.sealed);
        own = { hash, mailer: createTransport(settings), from: settings.from };
      }
    }
    if (previous && previous !== own) previous.mailer.close();
    const from = deps.senderFor ? deps.senderFor(row?.offer ?? null) : deps.from;
    const entry: Entry = { readAt: now(), organizationName: row?.name, from, own };
    entries.set(organizationId, entry);
    return entry;
  }

  return {
    async mailerFor(organizationId: string): Promise<MailSender> {
      let entry = entries.get(organizationId);
      if (!entry || now() - entry.readAt >= ttlMs) {
        // Concurrent jobs of one organization share one read (and one transport).
        let pending = loading.get(organizationId);
        if (!pending) {
          pending = read(organizationId).finally(() => loading.delete(organizationId));
          loading.set(organizationId, pending);
        }
        entry = await pending;
      }
      if (entry.own) return { mailer: entry.own.mailer, from: entry.own.from, multiTenant: true };
      return { mailer: deps.mailer, from: entry.from, multiTenant: true, organizationName: entry.organizationName };
    },
    /** Closes every organization's own transport. */
    close(): void {
      for (const entry of entries.values()) entry.own?.mailer.close();
      entries.clear();
    },
  };
}

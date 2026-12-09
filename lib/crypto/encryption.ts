import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { currentOrganizationNow } from "@/db/tenant";

/**
 * AES-256-GCM encryption for secrets stored at rest (integration credentials, NFR-007).
 * Ciphertext format: `v1:<iv>:<tag>:<data>` (base64 parts). During key rotation the previous key
 * is tried after the current one, so rotation only needs ENCRYPTION_KEY + ENCRYPTION_KEY_PREVIOUS.
 */

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class DecryptionError extends Error {
  constructor(message = "Unable to decrypt value") {
    super(message);
    this.name = "DecryptionError";
  }
}

export type CipherKeys = { current: string; previous?: string };

export type Cipher = {
  /** `aad` (associated data, e.g. a row id) must be passed again to decrypt. */
  encrypt(plaintext: string, aad?: string): string;
  decrypt(ciphertext: string, aad?: string): string;
  /**
   * True when the value should be sealed again: it was written with the previous key, or before
   * sealed values carried their organization (0.29 and earlier).
   */
  needsReencryption(ciphertext: string, aad?: string): boolean;
  /** The same keys, sealing for `organizationId` whatever the current work's organization. */
  forOrganization(organizationId: string): Cipher;
};

/**
 * Where a cipher finds the organization it seals for (ADR-0023). Values are bound to their
 * organization: the organization is part of the associated data, so a value copied into another
 * organization's row does not open there. Undefined: no organization, the associated data alone.
 */
export type OrganizationOf = () => string | undefined;

function toKey(base64: string): Buffer {
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32) throw new Error("Encryption key must be 32 bytes (base64 encoded)");
  return key;
}

function decryptWith(key: Buffer, ciphertext: string, aad?: string): string {
  const parts = ciphertext.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) throw new DecryptionError("Malformed ciphertext");
  const [, iv, tag, data] = parts.map((part, i) => (i === 0 ? part : Buffer.from(part, "base64")));
  // Full-length IV and tag only: Node would otherwise accept a truncated authentication tag.
  if ((iv as Buffer).length !== IV_BYTES || (tag as Buffer).length !== TAG_BYTES) throw new DecryptionError("Malformed ciphertext");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv as Buffer, { authTagLength: TAG_BYTES });
    if (aad !== undefined) decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag as Buffer);
    return Buffer.concat([decipher.update(data as Buffer), decipher.final()]).toString("utf8");
  } catch {
    throw new DecryptionError();
  }
}

/** The associated data of a value sealed for `organizationId`. */
export function organizationAad(organizationId: string, aad?: string): string {
  return `org\u0000${organizationId}\u0000${aad ?? ""}`;
}

export function createCipher(keys: CipherKeys, organizationSource?: OrganizationOf): Cipher {
  // A cipher made with an organization source must find one to seal; one made without (tests,
  // scripts) seals with the associated data alone, as before.
  const sealsForOrganizations = organizationSource !== undefined;
  const organizationOf: OrganizationOf = organizationSource ?? (() => undefined);
  const current = toKey(keys.current);
  const previous = keys.previous ? toKey(keys.previous) : undefined;

  const withKeys = (ciphertext: string, aad?: string): { plaintext: string; usedPrevious: boolean } => {
    try {
      return { plaintext: decryptWith(current, ciphertext, aad), usedPrevious: false };
    } catch (error) {
      if (!previous) throw error;
      return { plaintext: decryptWith(previous, ciphertext, aad), usedPrevious: true };
    }
  };

  /**
   * The organization's associated data first. A value sealed before values carried their
   * organization (0.29 and earlier) still opens with the associated data alone, until
   * `cli rotate-keys` seals it again with the organization.
   */
  const tryDecrypt = (ciphertext: string, aad?: string): { plaintext: string; stale: boolean } => {
    const organizationId = organizationOf();
    if (organizationId === undefined) {
      const opened = withKeys(ciphertext, aad);
      return { plaintext: opened.plaintext, stale: opened.usedPrevious };
    }
    try {
      const opened = withKeys(ciphertext, organizationAad(organizationId, aad));
      return { plaintext: opened.plaintext, stale: opened.usedPrevious };
    } catch (error) {
      if (!(error instanceof DecryptionError)) throw error;
      return { plaintext: withKeys(ciphertext, aad).plaintext, stale: true };
    }
  };

  return {
    encrypt(plaintext, aad) {
      const organizationId = organizationOf();
      if (organizationId === undefined && sealsForOrganizations) throw new Error("Sealing needs an organization, and none is set (runAsTenant or a request host).");
      const bound = organizationId === undefined ? aad : organizationAad(organizationId, aad);
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", current, iv);
      if (bound !== undefined) cipher.setAAD(Buffer.from(bound, "utf8"));
      const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return [VERSION, iv, tag, data].map((p) => (typeof p === "string" ? p : p.toString("base64"))).join(":");
    },
    decrypt: (ciphertext, aad) => tryDecrypt(ciphertext, aad).plaintext,
    needsReencryption: (ciphertext, aad) => tryDecrypt(ciphertext, aad).stale,
    forOrganization: (organizationId) => createCipher(keys, () => organizationId),
  };
}

/** SHA-256 hex digest, used for storing tokens and API keys hashed (NFR-007). */
export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

type KeyEnv = { ENCRYPTION_KEY: string; ENCRYPTION_KEY_PREVIOUS?: string };

/**
 * Cipher for the configured ENCRYPTION_KEY (and ENCRYPTION_KEY_PREVIOUS during rotation). It seals
 * for the organization of the work in progress (`runAsTenant`'s, the request's, or `default` on a
 * server with one organization). On a server with several, a value can't be sealed with no
 * organization: it would be bound to none.
 */
export function cipherFromEnv(env: KeyEnv): Cipher {
  return createCipher({ current: env.ENCRYPTION_KEY, previous: env.ENCRYPTION_KEY_PREVIOUS }, currentOrganizationNow);
}



// Server-only: AES-256-GCM sealing for the encrypted key store.
//
// TSUBAKI_MASTER_KEY (32 random bytes, base64, from fnox) never touches the
// disk. Each sealed value carries its own IV, and the additional data binds it
// to the record and the name it was sealed for, so a value copied into another
// user's record, or under another provider, fails to open.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export interface Sealed {
  iv: string;
  ciphertext: string;
  tag: string;
}

const KEY_BYTES = 32;
const IV_BYTES = 12;

/** The master key, or null when it is unset or not 32 bytes of base64. */
export function masterKey(): Buffer | null {
  const raw = process.env.TSUBAKI_MASTER_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === KEY_BYTES ? key : null;
}

const b64 = (buf: Buffer) => buf.toString("base64");

/** `context` is what the value belongs to, e.g. `<record>:<provider>`. */
export function seal(plain: string, context: string, key: Buffer): Sealed {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { iv: b64(iv), ciphertext: b64(ciphertext), tag: b64(cipher.getAuthTag()) };
}

/** The plain text, or null if the value was tampered with or sealed for another context or key. */
export function open(sealed: Sealed, context: string, key: Buffer): string | null {
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(sealed.ciphertext, "base64")),
      decipher.final(),
    ]);
    return plain.toString("utf8");
  } catch {
    return null;
  }
}

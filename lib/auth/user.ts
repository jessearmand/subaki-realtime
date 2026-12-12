// Who is calling, before the account is loaded. Pure, so it is tested without
// Cloudflare or the disk (user.test.ts).

import type { AccessClaims } from "./access-jwt";

export interface Identity {
  /** The Access subject, or "dev" for the local dev user. */
  sub: string;
  email?: string;
  /** Owners may spend the keys fnox gives the server. */
  owner: boolean;
  /**
   * Which account and key record this caller uses. Every owner shares one,
   * so the dev user on localhost and the owner signed in through the tunnel
   * see the same history, memory and saved keys.
   */
  recordId: string;
  /** The local dev user (no Access settings, not a production build). */
  dev: boolean;
}

export const OWNER_RECORD_ID = "owner";

/** TSUBAKI_OWNER_EMAILS: comma- or space-separated, case-insensitive. */
export function ownerEmails(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set(
    (env.TSUBAKI_OWNER_EMAILS ?? "")
      .split(/[\s,]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function identityFromClaims(
  claims: AccessClaims,
  owners: Set<string> = ownerEmails(),
): Identity {
  const owner = !!claims.email && owners.has(claims.email.toLowerCase());
  return {
    sub: claims.sub,
    email: claims.email,
    owner,
    recordId: owner ? OWNER_RECORD_ID : `sub:${claims.sub}`,
    dev: false,
  };
}

export const DEV_IDENTITY: Identity = {
  sub: "dev",
  owner: true,
  recordId: OWNER_RECORD_ID,
  dev: true,
};

/**
 * The dev user, or the reason there is none. A production build (the one the
 * tunnel serves) never falls back to it, so a missing Access setting there
 * refuses everybody instead of letting everybody in.
 */
export function devIdentityOrRefuse(env: NodeJS.ProcessEnv = process.env): Identity | null {
  return env.NODE_ENV === "production" ? null : DEV_IDENTITY;
}

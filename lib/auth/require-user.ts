// Server-only: the gate every API route calls first.
//
//   const user = await requireUser(req);
//   if (user instanceof Response) return user;
//
// Behind the tunnel, Cloudflare Access has already asked for a login; this
// checks its signed token again on the origin, then loads the account. With no
// Access settings, `next dev` uses a dev user (an owner); a production build
// with no Access settings refuses everybody.

import { accessSetting, verifyAccessJwt } from "./access-jwt";
import { loadAccount } from "./account";
import { SIGN_IN_SCHEME } from "./sign-in";
import { devIdentityOrRefuse, identityFromClaims, type Identity } from "./user";

export type { Identity } from "./user";

export interface User extends Identity {
  /** History and memory are filed under this id (lib/auth/account.ts). */
  visitorId: string;
  /** False until a browser has given the account its existing id. */
  adopted: boolean;
}

const ACCESS_HEADER = "cf-access-jwt-assertion";
let warnedDev = false;

function refuse(error: string, status: number, headers: Record<string, string> = {}): Response {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** The caller's identity without the account: enough to pick their keys (the STT proxy). */
export async function requireIdentity(req: Request): Promise<Identity | Response> {
  const setting = accessSetting();
  if (setting.state === "broken") {
    console.error(`[auth] ${setting.missing} is not set; refusing every request.`);
    return refuse("Sign-in is misconfigured on the server.", 503);
  }
  if (setting.state === "off") {
    const dev = devIdentityOrRefuse();
    if (!dev) return refuse("Sign-in is not configured on the server.", 503);
    if (!warnedDev) {
      warnedDev = true;
      console.warn(
        "[auth] No Access settings: every request is the local dev user (an owner). Don't expose this server.",
      );
    }
    return dev;
  }
  const claims = await verifyAccessJwt(req.headers.get(ACCESS_HEADER), setting.config);
  if (!claims) return refuse("Sign in first.", 401, { "WWW-Authenticate": SIGN_IN_SCHEME });
  return identityFromClaims(claims);
}

/** The signed-in user, or a Response the route returns as it is. */
export async function requireUser(req: Request): Promise<User | Response> {
  const identity = await requireIdentity(req);
  if (identity instanceof Response) return identity;
  try {
    const account = await loadAccount(identity.recordId);
    return { ...identity, visitorId: account.visitorId, adopted: account.adopted };
  } catch (err) {
    console.error("[auth] account load failed:", err instanceof Error ? err.message : err);
    return refuse("Your account could not be loaded. Try again.", 503);
  }
}

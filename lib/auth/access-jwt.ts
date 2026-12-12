// Server-only: Cloudflare Access settings and JWT verification.
//
// Cloudflare Access signs every request it lets through with a JWT in the
// `Cf-Access-Jwt-Assertion` header. The server checks the signature against
// the team's public keys, the issuer (the team domain), the audience (this
// application's AUD tag) and the expiry, so a request that reached the origin
// some other way, or with a token minted for another application, is refused.

import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";

export interface AccessConfig {
  /** https://<team>.cloudflareaccess.com, no trailing slash. */
  teamDomain: string;
  /** The Access application's Audience (AUD) tag. */
  aud: string;
}

export interface AccessClaims {
  sub: string;
  email?: string;
}

export type AccessSetting =
  | { state: "off" }
  | { state: "on"; config: AccessConfig }
  /** One of the two values is set without the other: refuse everybody. */
  | { state: "broken"; missing: string };

/** CF_ACCESS_TEAM_DOMAIN may be given with or without https://. */
export function normalizeTeamDomain(raw: string): string | null {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" || url.pathname.replace(/\/+$/, "") !== "") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function accessSetting(env: NodeJS.ProcessEnv = process.env): AccessSetting {
  const rawTeam = env.CF_ACCESS_TEAM_DOMAIN?.trim() ?? "";
  const aud = env.CF_ACCESS_AUD?.trim() ?? "";
  if (!rawTeam && !aud) return { state: "off" };
  if (!aud) return { state: "broken", missing: "CF_ACCESS_AUD" };
  const teamDomain = rawTeam ? normalizeTeamDomain(rawTeam) : null;
  if (!teamDomain) return { state: "broken", missing: "CF_ACCESS_TEAM_DOMAIN" };
  return { state: "on", config: { teamDomain, aud } };
}

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function keySet(teamDomain: string) {
  let jwks = keySets.get(teamDomain);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", teamDomain));
    keySets.set(teamDomain, jwks);
  }
  return jwks;
}

/** The token's claims, or null for a missing, expired, forged or foreign token. */
export async function verifyAccessJwt(
  token: string | null | undefined,
  config: AccessConfig,
): Promise<AccessClaims | null> {
  if (!token) return null;
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, keySet(config.teamDomain), {
      issuer: config.teamDomain,
      audience: config.aud,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "sub"],
    }));
  } catch {
    return null;
  }
  if (typeof payload.sub !== "string" || !payload.sub) return null;
  const email = typeof payload.email === "string" ? payload.email : undefined;
  return { sub: payload.sub, email };
}

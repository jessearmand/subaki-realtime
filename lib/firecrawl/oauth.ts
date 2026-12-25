// Firecrawl MCP OAuth client — server-side only (imported by API routes).
//
// Implements the app side of Firecrawl's keyless MCP endpoint
// (https://mcp.firecrawl.dev/v2/mcp): OAuth 2.0 Authorization Code + PKCE
// (S256) with RFC 7591 Dynamic Client Registration and RFC 8707 resource
// indicators, per docs.firecrawl.dev/developer-guides/mcp-setup-guides/oauth.
//
// Why this lives on our server: the OpenAI Realtime API is the MCP *client*
// that executes tool calls — it only needs a bearer token in the session's
// tool config. This module owns obtaining and refreshing that token. The
// browser only ever sees the short-lived scoped access token, never a raw
// `fc-` API key — which is the point of the OAuth path.
//
// The registered client id and tokens persist per account in the encrypted
// key store (lib/keys/store.ts, `firecrawl-oauth`). Access tokens expire after
// ~1h; refresh tokens rotate on every use, so the record is rewritten on each
// refresh. An owner's old `.firecrawl/oauth.json` (the dev-only file this
// replaced) is imported once, the first time the store has nothing.

import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import type { Identity } from "@/lib/auth/user";
import { keyStoreWritable, readSecret, writeSecret } from "@/lib/keys/store";
import { FIRECRAWL_MCP_URL } from "./config";

const AUTHORIZATION_ENDPOINT = "https://www.firecrawl.dev/api/oauth/authorize";
const TOKEN_ENDPOINT = "https://www.firecrawl.dev/api/oauth/token";
const REGISTRATION_ENDPOINT = "https://www.firecrawl.dev/api/oauth/register";
const SCOPE = "firecrawl:global";

const LEGACY_STORE_PATH = join(process.cwd(), ".firecrawl", "oauth.json");

type Caller = Pick<Identity, "recordId" | "owner">;
/** Refresh this many ms before the recorded expiry to absorb clock skew. */
const EXPIRY_SLACK_MS = 60_000;

interface StoredClient {
  client_id: string;
  redirect_uri: string;
}

interface StoredTokens {
  access_token: string;
  refresh_token?: string;
  /** Absolute epoch ms when access_token expires. */
  expires_at: number;
}

interface OauthStore {
  client?: StoredClient;
  tokens?: StoredTokens;
}

function readLegacyStore(): OauthStore | null {
  try {
    return JSON.parse(readFileSync(LEGACY_STORE_PATH, "utf8")) as OauthStore;
  } catch {
    return null;
  }
}

async function loadStore(caller: Caller): Promise<OauthStore> {
  const saved = await readSecret(caller.recordId, "firecrawl-oauth");
  if (saved) {
    try {
      return JSON.parse(saved) as OauthStore;
    } catch {
      return {};
    }
  }
  const legacy = caller.owner ? readLegacyStore() : null;
  if (legacy && keyStoreWritable()) await saveStore(caller, legacy);
  return legacy ?? {};
}

async function saveStore(caller: Caller, store: OauthStore): Promise<void> {
  if (!keyStoreWritable()) {
    throw new Error("TSUBAKI_MASTER_KEY is not set on the server, so Firecrawl can't be saved.");
  }
  await writeSecret(caller.recordId, "firecrawl-oauth", JSON.stringify(store));
}

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface Pkce {
  verifier: string;
  challenge: string;
}

/** RFC 7636 PKCE pair; Firecrawl supports S256 only. */
export function createPkce(): Pkce {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

export function createState(): string {
  return base64url(randomBytes(16));
}

/**
 * Dynamic Client Registration (RFC 7591). Firecrawl issues public clients
 * (`token_endpoint_auth_method: "none"`), so there is no secret to keep.
 * The client_id is cached in the store and reused while the redirect_uri
 * (derived from the dev server origin) stays the same.
 */
export async function ensureClient(caller: Caller, redirectUri: string): Promise<string> {
  const store = await loadStore(caller);
  if (store.client && store.client.redirect_uri === redirectUri) {
    return store.client.client_id;
  }
  const res = await fetch(REGISTRATION_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Tsubaki realtime voice console (dev)",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: SCOPE,
    }),
  });
  if (!res.ok) {
    throw new Error(`Firecrawl client registration failed (${res.status})`);
  }
  const data = (await res.json()) as { client_id?: unknown };
  const clientId = asBoundedString(data.client_id);
  if (!clientId) throw new Error("Firecrawl registration returned no usable client_id");
  await saveStore(caller, { ...store, client: { client_id: clientId, redirect_uri: redirectUri } });
  return clientId;
}

export function buildAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const url = new URL(AUTHORIZATION_ENDPOINT);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  // RFC 8707: bind the token to the MCP endpoint specifically.
  url.searchParams.set("resource", FIRECRAWL_MCP_URL);
  return url.toString();
}

interface TokenResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
}

// Everything persisted to the store is validated + bounded first (CodeQL
// js/http-to-file-access): the write path itself is a fixed 0600 JSON file,
// but the field values arrive over the network — accept only non-empty
// strings of sane length and a clamped expiry.
const MAX_FIELD_LENGTH = 8192;

function asBoundedString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_FIELD_LENGTH
    ? value
    : null;
}

/** Clamp expires_in to [1 min, 24 h]; anything absent or absurd → 1 h. */
function clampExpiresIn(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 3600;
  return Math.min(Math.max(n, 60), 86_400);
}

async function requestTokens(body: URLSearchParams): Promise<StoredTokens> {
  const res = await fetch(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) {
    throw new Error(`Firecrawl token request failed (${res.status})`);
  }
  const data = (await res.json()) as TokenResponse;
  const accessToken = asBoundedString(data.access_token);
  if (!accessToken) throw new Error("Firecrawl token response had no usable access_token");
  return {
    access_token: accessToken,
    refresh_token: asBoundedString(data.refresh_token) ?? undefined,
    expires_at: Date.now() + clampExpiresIn(data.expires_in) * 1000,
  };
}

/** Authorization-code exchange; persists the resulting tokens. */
export async function exchangeCode(
  caller: Caller,
  params: {
    code: string;
    verifier: string;
    redirectUri: string;
    clientId: string;
  },
): Promise<void> {
  const tokens = await requestTokens(
    new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      redirect_uri: params.redirectUri,
      client_id: params.clientId,
      code_verifier: params.verifier,
      resource: FIRECRAWL_MCP_URL,
    }),
  );
  await saveStore(caller, { ...(await loadStore(caller)), tokens });
}

/**
 * Returns a currently-valid access token, refreshing (and persisting the
 * rotated refresh token) when the stored one is expired or about to expire.
 * Returns null when the user hasn't completed the OAuth flow yet.
 */
export function getValidAccessToken(caller: Caller): Promise<string | null> {
  // One at a time per account: a refresh token works once, and Firecrawl
  // revokes the whole connection when a second refresh reuses it.
  const running = pendingTokens.get(caller.recordId);
  if (running) return running;
  const next = loadOrRefresh(caller).finally(() => pendingTokens.delete(caller.recordId));
  pendingTokens.set(caller.recordId, next);
  return next;
}

const pendingTokens = new Map<string, Promise<string | null>>();

async function loadOrRefresh(caller: Caller): Promise<string | null> {
  const store = await loadStore(caller);
  const tokens = store.tokens;
  if (!tokens) return null;
  if (tokens.expires_at - EXPIRY_SLACK_MS > Date.now()) return tokens.access_token;
  if (!tokens.refresh_token || !store.client) return null;
  try {
    const next = await requestTokens(
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
        client_id: store.client.client_id,
        resource: FIRECRAWL_MCP_URL,
      }),
    );
    // Rotating refresh tokens: keep the old one only if none was returned.
    await saveStore(caller, {
      ...store,
      tokens: { ...next, refresh_token: next.refresh_token ?? tokens.refresh_token },
    });
    return next.access_token;
  } catch {
    return null;
  }
}

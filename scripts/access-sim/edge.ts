// A local stand-in for the Cloudflare Access edge, to test what the app does
// when a sign-in expires, in any browser and without touching the real Access
// setup. Started by `mise run access-sim`; see AGENTS.md (Sign-in and keys).
//
//   http://localhost:EDGE_PORT  the app, proxied like cloudflared does
//                               (/stt-ws to the STT proxy, the rest to next dev)
//   http://HOST:TEAM_PORT       the "team domain": login page, and the switch
//                               POST /__access-sim/{expire,restore}, GET /__access-sim/state
//
// While signed in, everything passes through. Once expired, every new request
// gets the answer the real edge gives (refusal.ts). Like the real edge, it
// checks a WebSocket only when it opens: a socket opened before the expiry
// stays open. Signing in again on the login page restores the session.

import type { ServerWebSocket } from "bun";
import { APP_PORT, EDGE_PORT, HOST, STT_PORT, TEAM_ORIGIN, TEAM_PORT } from "./config";
import { loginPage } from "./login-page";
import { accessRefusal } from "./refusal";

/** Dev-only traffic with no production counterpart; expiring it only adds noise. */
const NEVER_EXPIRES = /^\/_next\/(webpack-)?hmr\b/;
/** Request headers a proxy must not copy to the next hop. */
const HOP_BY_HOP = ["connection", "keep-alive", "upgrade", "transfer-encoding", "te", "trailer"];

let expired = false;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let expiresAt: number | undefined;

function setExpired(value: boolean, reason: string): void {
  clearTimeout(expiryTimer);
  expiryTimer = undefined;
  expiresAt = undefined;
  if (expired !== value) console.log(`[access-sim] ${value ? "EXPIRED" : "signed in"} (${reason})`);
  expired = value;
}

function upstreamOrigin(pathname: string): string {
  return `http://${HOST}:${/^\/stt-ws/.test(pathname) ? STT_PORT : APP_PORT}`;
}

function loginUrl(url: URL): string {
  const login = new URL(`/cdn-cgi/access/login/${url.host}`, TEAM_ORIGIN);
  login.searchParams.set("redirect_url", url.href);
  return login.href;
}

function forwardedHeaders(req: Request, url: URL): Headers {
  const headers = new Headers(req.headers);
  for (const name of HOP_BY_HOP) headers.delete(name);
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
  return headers;
}

async function proxyHttp(req: Request, url: URL): Promise<Response> {
  const target = new URL(url.pathname + url.search, upstreamOrigin(url.pathname));
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  try {
    const res = await fetch(target, {
      method: req.method,
      headers: forwardedHeaders(req, url),
      body: hasBody ? req.body : undefined,
      redirect: "manual",
      // Pass the body on as sent: Bun would unpack it but keep Content-Encoding.
      decompress: false,
    });
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  } catch (err) {
    console.error(`[access-sim] ${req.method} ${url.pathname}: upstream failed:`, err);
    return new Response("Bad gateway (access-sim)", { status: 502 });
  }
}

interface SocketPair {
  target: string;
  headers: Record<string, string>;
  protocols: string[];
  upstream?: WebSocket;
  pending: (string | Uint8Array)[];
}

function socketPair(req: Request, url: URL): SocketPair {
  const target = new URL(url.pathname + url.search, upstreamOrigin(url.pathname));
  target.protocol = "ws:";
  const headers: Record<string, string> = {};
  for (const name of ["origin", "cookie", "user-agent"]) {
    const value = req.headers.get(name);
    if (value) headers[name] = value;
  }
  headers.host = url.host;
  const protocols = (req.headers.get("sec-websocket-protocol") ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return { target: target.href, headers, protocols, pending: [] };
}

function openUpstream(client: ServerWebSocket<SocketPair>): void {
  const pair = client.data;
  // Bun's WebSocket takes headers, which the browser's doesn't.
  const upstream = new WebSocket(pair.target, {
    headers: pair.headers,
    protocols: pair.protocols,
  } as unknown as string[]);
  upstream.binaryType = "arraybuffer";
  pair.upstream = upstream;
  upstream.onopen = () => {
    for (const message of pair.pending) upstream.send(message);
    pair.pending = [];
  };
  upstream.onmessage = (event) => {
    client.send(
      typeof event.data === "string" ? event.data : new Uint8Array(event.data as ArrayBuffer),
    );
  };
  upstream.onclose = (event) => client.close(event.code === 1005 ? 1000 : event.code, event.reason);
  upstream.onerror = () => client.close(1011, "upstream error");
}

const edge = Bun.serve<SocketPair>({
  hostname: HOST,
  port: EDGE_PORT,
  fetch(req, server) {
    const url = new URL(req.url);
    if (expired && !NEVER_EXPIRES.test(url.pathname)) return accessRefusal(req, url, loginUrl(url));
    if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
      const pair = socketPair(req, url);
      const headers = pair.protocols[0]
        ? { "Sec-WebSocket-Protocol": pair.protocols[0] }
        : undefined;
      if (server.upgrade(req, { data: pair, headers })) return undefined;
      return new Response("WebSocket upgrade failed (access-sim)", { status: 400 });
    }
    return proxyHttp(req, url);
  },
  websocket: {
    open: openUpstream,
    message(client, message) {
      const { upstream, pending } = client.data;
      if (upstream?.readyState === WebSocket.OPEN) upstream.send(message);
      else pending.push(message);
    },
    close(client) {
      client.data.upstream?.close();
    },
  },
});

function redirectBack(raw: FormDataEntryValue | null): Response {
  // Only back into the app, never to a URL a form could make up.
  const fallback = `http://localhost:${EDGE_PORT}/`;
  let target = fallback;
  if (typeof raw === "string") {
    try {
      const url = new URL(raw);
      if (url.port === String(EDGE_PORT) && /^(localhost|127\.0\.0\.1)$/.test(url.hostname))
        target = url.href;
    } catch {
      // keep the fallback
    }
  }
  return Response.redirect(target, 302);
}

function stateReply(): Response {
  const inSeconds =
    expiresAt === undefined ? null : Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
  return Response.json({ expired, expiresInSeconds: inSeconds });
}

const team = Bun.serve({
  hostname: HOST,
  port: TEAM_PORT,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/cdn-cgi/access/login/")) {
      return loginPage(url.searchParams.get("redirect_url") ?? `http://localhost:${EDGE_PORT}/`);
    }
    if (url.pathname === "/cdn-cgi/access/callback" && req.method === "POST") {
      setExpired(false, "signed in on the login page");
      return redirectBack((await req.formData()).get("redirect_url"));
    }
    if (url.pathname === "/__access-sim/state") return stateReply();
    if (url.pathname === "/__access-sim/expire" && req.method === "POST") {
      const seconds = Number(url.searchParams.get("in") ?? 0);
      if (!Number.isFinite(seconds) || seconds < 0)
        return new Response("bad ?in=", { status: 400 });
      if (seconds === 0) setExpired(true, "switch");
      else {
        clearTimeout(expiryTimer);
        expiresAt = Date.now() + seconds * 1000;
        expiryTimer = setTimeout(() => setExpired(true, `timer, ${seconds}s`), seconds * 1000);
        console.log(`[access-sim] sign-in expires in ${seconds}s`);
      }
      return stateReply();
    }
    if (url.pathname === "/__access-sim/restore" && req.method === "POST") {
      setExpired(false, "switch");
      return stateReply();
    }
    return new Response("Not found", { status: 404 });
  },
});

console.log(`[access-sim] open http://localhost:${edge.port} (app :${APP_PORT}, STT :${STT_PORT})`);
console.log(
  `[access-sim] team domain ${team.url.origin}; signed in. Expire with: mise run access-sim-expire`,
);

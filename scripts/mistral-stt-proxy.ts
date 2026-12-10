// Standalone Bun WebSocket proxy for Mistral realtime transcription.
//
// Why this exists: Mistral's realtime-STT endpoint authenticates with an
// `Authorization: Bearer` header on the WebSocket *handshake* (the Python SDK
// sets it via `websockets.connect(..., additional_headers=...)`). The browser
// `WebSocket` constructor cannot set request headers, so the browser can't
// connect directly. This proxy bridges the gap:
//
//   browser ──ws(no auth)──▶ this proxy ──wss(Bearer header)──▶ api.mistral.ai
//
// It is a dumb pipe: every text/binary frame is forwarded verbatim in both
// directions. The only thing it adds is the auth header (and the upstream URL),
// so the Mistral key never reaches the client. Bun's `WebSocket` client accepts
// a `headers` option — the piece a browser lacks.
//
// Every upgrade goes through the same sign-in check as the API routes
// (lib/auth/require-user.ts), and the key is the caller's: their own Mistral
// key from Settings, or for the owner MISTRAL_API_KEY from fnox. Behind the
// tunnel the proxy serves /stt-ws on the app's hostname, so the Access cookie
// covers it; on localhost it answers on any path.
//
// Run with secrets loaded: `fnox exec -- bun run scripts/mistral-stt-proxy.ts`
// (or `mise run stt-proxy`). Port via STT_PROXY_PORT (default 3001); bind
// address via STT_PROXY_HOST (`mise run serve` sets 127.0.0.1, so a device on
// the LAN can't go around Access).

import { requireIdentity } from "@/lib/auth/require-user";
import { missingKeyMessage, resolveKey } from "@/lib/keys/resolve";

const UPSTREAM_BASE = "wss://api.mistral.ai/v1/audio/transcriptions/realtime";
const DEFAULT_MODEL = "voxtral-mini-transcribe-realtime-2602";
const PORT = Number(process.env.STT_PROXY_PORT ?? 3001);
const HOST = process.env.STT_PROXY_HOST || undefined;

// Per-connection state hung off the ServerWebSocket.
interface ProxyData {
  upstream: WebSocket | null;
  // Frames received from the browser before the upstream socket is open.
  pending: Array<string | ArrayBufferLike>;
  closed: boolean;
  model: string;
  apiKey: string;
}

function originHostname(origin: string): string | null {
  try {
    return new URL(origin).hostname;
  } catch {
    return null; // "null" or garbage: never the page's own host
  }
}

function hostnameOf(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

const server = Bun.serve<ProxyData, undefined>({
  port: PORT,
  hostname: HOST,
  async fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === "/health") {
      return new Response("ok", { status: 200 });
    }
    // A browser always sends Origin on a WebSocket upgrade: refuse a page on
    // another site, so the socket never depends on the Access cookie's SameSite.
    // Hostnames only: in dev the page is localhost:3000 and the proxy :3001.
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (origin && host && originHostname(origin) !== hostnameOf(host)) {
      return new Response("Cross-site WebSocket refused.", { status: 403 });
    }
    const user = await requireIdentity(req);
    if (user instanceof Response) return user;
    const apiKey = await resolveKey("mistral", user);
    if (!apiKey) return new Response(missingKeyMessage("mistral", user), { status: 503 });
    // Forward the model query param through to Mistral (default if absent).
    const model = url.searchParams.get("model") ?? DEFAULT_MODEL;
    const upgraded = srv.upgrade(req, {
      data: { upstream: null, pending: [], closed: false, model, apiKey },
    });
    if (upgraded) return undefined;
    return new Response("This endpoint speaks WebSocket only.", { status: 426 });
  },
  websocket: {
    open(ws) {
      const data = ws.data;
      const upstreamUrl = `${UPSTREAM_BASE}?model=${encodeURIComponent(data.model)}`;
      const upstream = new WebSocket(upstreamUrl, {
        headers: { Authorization: `Bearer ${data.apiKey}` },
      } as unknown as string[]);
      upstream.binaryType = "arraybuffer";
      data.upstream = upstream;

      upstream.addEventListener("open", () => {
        for (const frame of data.pending) upstream.send(frame);
        data.pending = [];
      });
      upstream.addEventListener("message", (ev: MessageEvent) => {
        if (data.closed) return;
        ws.send(ev.data as string | ArrayBufferLike);
      });
      upstream.addEventListener("close", (ev: CloseEvent) => {
        if (!data.closed) ws.close(ev.code === 1006 ? 1011 : ev.code, ev.reason);
      });
      upstream.addEventListener("error", () => {
        if (!data.closed) ws.close(1011, "upstream error");
      });
    },
    message(ws, message) {
      const data = ws.data as ProxyData;
      const up = data.upstream;
      const frame = typeof message === "string" ? message : (message as Uint8Array).buffer;
      if (up && up.readyState === WebSocket.OPEN) up.send(frame);
      else data.pending.push(frame);
    },
    close(ws) {
      const data = ws.data as ProxyData;
      data.closed = true;
      try {
        data.upstream?.close();
      } catch {
        // already closing
      }
    },
  },
});

console.log(
  `[stt-proxy] listening on ws://${HOST ?? "localhost"}:${server.port}  →  ${UPSTREAM_BASE} (default model ${DEFAULT_MODEL})`,
);

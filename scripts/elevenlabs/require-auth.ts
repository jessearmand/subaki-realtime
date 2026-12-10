// Turns on `enable_auth` for every agent the app opens (the 14 generated
// persona agents, ZARA in EN and JA, and the env fallback agent), so an agent
// id alone no longer starts a call: the browser needs a conversation token
// from /api/elevenlabs/token, which only a signed-in user gets.
//
//   fnox exec -- bun run scripts/elevenlabs/require-auth.ts           # show
//   fnox exec -- bun run scripts/elevenlabs/require-auth.ts --apply   # change
//   fnox exec -- bun run scripts/elevenlabs/require-auth.ts --undo    # back to public
//
// Run --apply only after the token route works on localhost: from then on
// every ElevenLabs call, local ones too, goes through it. Needs
// ELEVENLABS_API_KEY with the `convai_write` scope. Only `enable_auth`
// changes; each agent's allowlist and other auth settings stay as they are.
// Never print a fetched agent config: it carries secret references.

import { elevenLabsAgentIds } from "@/lib/realtime/elevenlabs-agent";

const API = "https://api.elevenlabs.io/v1/convai/agents";
const apply = process.argv.includes("--apply");
const undo = process.argv.includes("--undo");
const target = !undo;

const apiKey = process.env.ELEVENLABS_API_KEY;
if (!apiKey) throw new Error("set ELEVENLABS_API_KEY via fnox exec");

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "xi-api-key": apiKey as string, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`${method} ${url}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

interface AgentAuth {
  name?: string;
  platform_settings?: { auth?: Record<string, unknown> & { enable_auth?: boolean } };
}

let changed = 0;
for (const id of elevenLabsAgentIds()) {
  const agent = await call<AgentAuth>("GET", `${API}/${id}`);
  const auth = agent.platform_settings?.auth ?? {};
  const now = auth.enable_auth === true;
  const label = `${agent.name ?? "?"} (${id})`;
  if (now === target) {
    console.log(`ok       ${label}: enable_auth=${now}`);
    continue;
  }
  if (!(apply || undo)) {
    console.log(`would    ${label}: enable_auth ${now} → ${target}`);
    continue;
  }
  await call("PATCH", `${API}/${id}`, {
    // A partial update: the rest of `auth` (allowlist, tokens) stays as it is.
    platform_settings: { auth: { enable_auth: target } },
  });
  changed++;
  console.log(`changed  ${label}: enable_auth ${now} → ${target}`);
}
if (!(apply || undo)) console.log("\nNothing changed. Re-run with --apply to require tokens.");
else console.log(`\n${changed} agent(s) changed.`);

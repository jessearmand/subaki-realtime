// Gives every agent the app opens (the 14 generated persona agents, ZARA in EN
// and JA, and the env fallback agent) the `web_search` client tool. ElevenLabs
// has no web search of its own: the agent calls the tool, and the browser
// answers it through /api/firecrawl/search (use-realtime-session.ts).
//
//   fnox exec -- bun run scripts/elevenlabs/web-search-tool.ts           # show
//   fnox exec -- bun run scripts/elevenlabs/web-search-tool.ts --apply   # create/update the tool, attach it
//   fnox exec -- bun run scripts/elevenlabs/web-search-tool.ts --undo    # detach it (the tool stays)
//
// Apply only once the app that answers the tool is deployed: an older one
// leaves the agent waiting until the tool times out. Rerun --apply after
// changing the definition in lib/firecrawl/config.ts. Needs ELEVENLABS_API_KEY
// with the `convai_write` scope. Each agent keeps its other tools, and its
// prompt: when to search is in the tool's description.
// Never print a fetched agent config: it carries secret references.

import {
  WEB_SEARCH_DESCRIPTION,
  WEB_SEARCH_PARAMETERS,
  WEB_SEARCH_TOOL_NAME,
} from "@/lib/firecrawl/config";
import { elevenLabsAgentIds } from "@/lib/realtime/elevenlabs-agent";

const API = "https://api.elevenlabs.io/v1/convai";
const apply = process.argv.includes("--apply");
const undo = process.argv.includes("--undo");
if (apply && undo) throw new Error("pick one of --apply and --undo");

const TOOL_CONFIG = {
  type: "client",
  name: WEB_SEARCH_TOOL_NAME,
  description: WEB_SEARCH_DESCRIPTION,
  parameters: WEB_SEARCH_PARAMETERS,
  // The agent needs the results, and waits for them.
  expects_response: true,
  response_timeout_secs: 20,
};

const apiKey = process.env.ELEVENLABS_API_KEY;
if (!apiKey) throw new Error("set ELEVENLABS_API_KEY via fnox exec");

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "xi-api-key": apiKey as string, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`${method} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

interface ToolEntry {
  id: string;
  tool_config: { type?: string; name?: string };
}

/** The workspace's web_search client tool, looked up by name on every page. */
async function findTool(): Promise<string | undefined> {
  const found: string[] = [];
  let cursor: string | null = null;
  do {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const page: { tools: ToolEntry[]; has_more?: boolean; next_cursor?: string | null } =
      await call("GET", `/tools?page_size=100${query}`);
    for (const t of page.tools) {
      if (t.tool_config.name === WEB_SEARCH_TOOL_NAME && t.tool_config.type === "client") {
        found.push(t.id);
      }
    }
    cursor = page.has_more ? (page.next_cursor ?? null) : null;
  } while (cursor);
  if (found.length > 1)
    throw new Error(`more than one client tool is named ${WEB_SEARCH_TOOL_NAME}`);
  return found[0];
}

let toolId = await findTool();
console.log(`tool ${WEB_SEARCH_TOOL_NAME}: ${toolId ?? "not created yet"}`);
if (apply) {
  if (toolId) await call("PATCH", `/tools/${toolId}`, { tool_config: TOOL_CONFIG });
  else toolId = (await call<ToolEntry>("POST", "/tools", { tool_config: TOOL_CONFIG })).id;
  console.log(`tool ${WEB_SEARCH_TOOL_NAME}: saved as ${toolId}`);
}

interface AgentTools {
  name?: string;
  conversation_config?: { agent?: { prompt?: { tool_ids?: string[] | null } } };
}

for (const id of elevenLabsAgentIds()) {
  const agent = await call<AgentTools>("GET", `/agents/${id}`);
  const now = agent.conversation_config?.agent?.prompt?.tool_ids ?? [];
  const label = `${agent.name ?? "?"} (${id})`;
  const has = !!toolId && now.includes(toolId);
  if (has === !undo) {
    console.log(`ok       ${label}: ${has ? "has" : "without"} ${WEB_SEARCH_TOOL_NAME}`);
    continue;
  }
  const change = undo ? "detach" : "attach";
  if (!(apply || undo) || !toolId) {
    console.log(`would    ${label}: ${change}`);
    continue;
  }
  const toolIds = undo ? now.filter((t) => t !== toolId) : [...now, toolId];
  await call("PATCH", `/agents/${id}`, {
    conversation_config: { agent: { prompt: { tool_ids: toolIds } } },
  });
  console.log(`changed  ${label}: ${change}`);
}
if (!(apply || undo)) console.log("\nNothing changed. Re-run with --apply to attach the tool.");

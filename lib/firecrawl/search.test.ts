// Runs offline: the key store is the in-process one and fetch is faked.

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { writeSecret } from "@/lib/keys/store";
import { MAX_SEARCH_QUERY_CHARS, searchQueryFrom } from "./config";
import { formatResults, parseResults, plainText, searchAccess, searchWeb } from "./search";

const ENV = ["TSUBAKI_MASTER_KEY", "ARCHIL_API_KEY", "FIRECRAWL_API_KEY"] as const;
const saved = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
const realFetch = globalThis.fetch;
let sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];

function reply(respond: () => Response) {
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({
      url: String(url),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return respond();
  }) as typeof fetch;
}

beforeEach(() => {
  sent = [];
  process.env.TSUBAKI_MASTER_KEY = randomBytes(32).toString("base64");
  delete process.env.ARCHIL_API_KEY;
  process.env.FIRECRAWL_API_KEY = "fc-server";
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const name of ENV) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

const BODY = {
  success: true,
  data: {
    web: [{ title: "Camellia", url: "https://a.example", description: "Blooms\n in  winter" }],
  },
};
const RESULT = [{ title: "Camellia", url: "https://a.example", snippet: "Blooms in winter" }];

describe("searchAccess", () => {
  test("a guest without a key or connection has none; the server key is the owner's", async () => {
    expect(await searchAccess({ recordId: "sub:fc-none", owner: false })).toBeNull();
    expect(await searchAccess({ recordId: "fc-owner", owner: true })).toEqual({
      kind: "key",
      key: "fc-server",
    });
  });

  test("falls back to the OAuth connection", async () => {
    const tokens = { access_token: "oauth-token", expires_at: Date.now() + 600_000 };
    await writeSecret("sub:fc-oauth", "firecrawl-oauth", JSON.stringify({ tokens }));
    expect(await searchAccess({ recordId: "sub:fc-oauth", owner: false })).toEqual({
      kind: "oauth",
      token: "oauth-token",
    });
  });
});

describe("searchWeb", () => {
  test("a key searches the REST API, from Japan in a Japanese session", async () => {
    reply(() => Response.json(BODY));
    expect(await searchWeb({ kind: "key", key: "fc-x" }, "椿", "ja")).toEqual(RESULT);
    expect(sent[0].url).toBe("https://api.firecrawl.dev/v2/search");
    expect(sent[0].headers.get("authorization")).toBe("Bearer fc-x");
    expect(sent[0].body).toMatchObject({ query: "椿", country: "JP" });
  });

  test("an OAuth token searches through the MCP server, which answers as SSE", async () => {
    const message = {
      jsonrpc: "2.0",
      id: 1,
      result: { content: [{ type: "text", text: JSON.stringify(BODY) }] },
    };
    reply(() => new Response(`event: message\ndata: ${JSON.stringify(message)}\n\n`));
    expect(await searchWeb({ kind: "oauth", token: "t" }, "camellia", "en")).toEqual(RESULT);
    expect(sent[0].url).toBe("https://mcp.firecrawl.dev/v2/mcp");
    expect(sent[0].body).toMatchObject({ params: { name: "firecrawl_search" } });
  });

  test("throws on a refusal from either", async () => {
    reply(() => new Response("no", { status: 402 }));
    await expect(searchWeb({ kind: "key", key: "k" }, "q", "en")).rejects.toThrow("402");
    const refused = { result: { isError: true, content: [{ type: "text", text: "no" }] } };
    reply(() => Response.json(refused));
    await expect(searchWeb({ kind: "oauth", token: "t" }, "q", "en")).rejects.toThrow();
  });
});

test("odd results and queries are tolerated", () => {
  expect(parseResults(null)).toEqual([]);
  expect(parseResults({ data: { web: [null, {}, { title: 3 }] } })).toEqual([]);
  expect(formatResults([])).toContain("nothing useful");
  expect(searchQueryFrom('{"query":"  a "}')).toBe("a");
  expect(searchQueryFrom("nope")).toBeNull();
  expect(searchQueryFrom({ query: " " })).toBeNull();
  expect(searchQueryFrom({ query: "x".repeat(999) })).toHaveLength(MAX_SEARCH_QUERY_CHARS);
});

describe("plainText", () => {
  test("keeps the words of links and drops images and addresses", () => {
    expect(plainText("## [Top](https://a.example/t?x=1)\n- [嵐 接近](https://a.example/1)")).toBe(
      "Top 嵐 接近",
    );
    // A news card: an image and line breaks inside one link.
    expect(
      plainText(
        "- [![A (b)](https://i.example/a_(1).jpg)\\\n\\\n**Storm** hits\\\n\\\n18:09](https://a.example/2)",
      ),
    ).toBe("Storm hits 18:09");
    expect(plainText('see https://a.example/x, or [this](/y "Title") now')).toBe("see or this now");
  });

  test("leaves ordinary text alone", () => {
    const text = "f(x) costs $5 (about 3 * 2) - really #1, snake_case";
    expect(plainText(text)).toBe(text);
  });

  test("runs before the length cut, so addresses don't use up the snippet", () => {
    const link = `[word](https://a.example/${"x".repeat(300)}) `;
    const web = [{ title: "t", url: "https://a.example", description: link.repeat(5) }];
    expect(parseResults({ data: { web } })[0].snippet).toBe("word word word word word");
  });
});

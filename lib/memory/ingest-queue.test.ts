// The ingest queue: a save lost to an expired sign-in or a dead network is sent
// again later; an answered one is not. Runs against a fake localStorage.

import { afterAll, beforeEach, expect, test } from "bun:test";
import { SIGN_IN_SCHEME } from "@/lib/auth/sign-in";
import { flushIngests, queueIngest } from "./ingest-queue";
import { setMemoryUserId } from "./user-id";

const store = new Map<string, string>();
const realStorage = globalThis.localStorage;
const realFetch = globalThis.fetch;
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as unknown as Storage;
afterAll(() => {
  globalThis.localStorage = realStorage;
  globalThis.fetch = realFetch;
});

const ME = "tsubaki-11111111-1111-4111-8111-111111111111";
const OTHER = "tsubaki-22222222-2222-4222-8222-222222222222";
const call = (conversationId: string) => ({ userId: ME, conversationId, lang: "en" as const });

let sent: string[] = [];
let respond: () => Response = () => Response.json({});
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  sent.push(JSON.parse(String(init.body)).conversationId);
  return respond();
}) as unknown as typeof fetch;

const ok = () => Response.json({ status: "queued" });
const signedOut = () =>
  new Response("", { status: 401, headers: { "WWW-Authenticate": SIGN_IN_SCHEME } });
const status = (code: number) => () => Response.json({ error: "x" }, { status: code });
const queued = (): string[] =>
  JSON.parse(store.get("tsubaki.memory-ingest") ?? "[]").map(
    (e: { conversationId: string }) => e.conversationId,
  );

beforeEach(() => {
  store.clear();
  sent = [];
  setMemoryUserId(ME);
});

test("a saved call leaves nothing behind", async () => {
  respond = ok;
  await queueIngest(call("conv_a"));
  expect(sent).toEqual(["conv_a"]);
  expect(queued()).toEqual([]);
});

test("a call that ended signed out is saved after the next sign-in", async () => {
  respond = signedOut;
  await queueIngest(call("conv_a"));
  for (let i = 0; i < 10; i++) await flushIngests(); // never given up while signed out
  expect(queued()).toEqual(["conv_a"]);
  sent = [];
  respond = ok;
  await flushIngests();
  expect(sent).toEqual(["conv_a"]);
  expect(queued()).toEqual([]);
});

test("a network failure keeps the call, and the next one that gets through sends it", async () => {
  respond = () => {
    throw new TypeError("Failed to fetch");
  };
  await queueIngest(call("conv_a"));
  respond = ok;
  await queueIngest(call("conv_b"));
  expect(sent).toEqual(["conv_a", "conv_b", "conv_a"]);
  expect(queued()).toEqual([]);
});

test("a final refusal is dropped; a passing failure is retried a few times", async () => {
  respond = status(403);
  await queueIngest(call("conv_a"));
  expect(queued()).toEqual([]);
  respond = status(502);
  await queueIngest(call("conv_b"));
  expect(queued()).toEqual(["conv_b"]);
  for (let i = 0; i < 10; i++) await flushIngests();
  expect(queued()).toEqual([]);
  expect(sent.filter((id) => id === "conv_b")).toHaveLength(5);
});

test("another visitor's calls on a shared browser stay put", async () => {
  respond = signedOut;
  await queueIngest(call("conv_a"));
  setMemoryUserId(OTHER);
  sent = [];
  respond = ok;
  await flushIngests();
  expect(sent).toEqual([]);
  expect(queued()).toEqual(["conv_a"]);
});

test("a broken stored value is ignored", async () => {
  store.set("tsubaki.memory-ingest", '{"not":"a list"}');
  respond = ok;
  await queueIngest(call("conv_a"));
  expect(sent).toEqual(["conv_a"]);
});

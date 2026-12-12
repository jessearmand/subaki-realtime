// apiFetch: an expired sign-in is told apart from a network failure and from a
// provider's 401 that a route passes on.

import { afterEach, expect, test } from "bun:test";
import { localizeCaption, makeT } from "@/lib/i18n";
import {
  SIGN_IN_EXPIRED_CAPTION,
  SignInExpiredError,
  apiFetch,
  onSignInExpired,
  requestFailureCaption,
} from "./api-fetch";
import { SIGN_IN_SCHEME } from "./sign-in";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function answer(res: () => Response): { headers: Headers[] } {
  const seen = { headers: [] as Headers[] };
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    seen.headers.push(new Headers(init?.headers));
    return res();
  }) as unknown as typeof fetch;
  return seen;
}

const refusal = (scheme: string) =>
  new Response("", { status: 401, headers: { "WWW-Authenticate": scheme } });

test("asks Access for a 401 and keeps the caller's headers", async () => {
  const seen = answer(() => new Response("ok"));
  await apiFetch("/api/x", { headers: { "Content-Type": "application/json" } });
  expect(seen.headers[0].get("X-Requested-With")).toBe("XMLHttpRequest");
  expect(seen.headers[0].get("Content-Type")).toBe("application/json");
});

test("throws on Access's 401 and on our own gate's, and tells the listeners", async () => {
  let told = 0;
  onSignInExpired(() => told++);
  for (const scheme of ['Cloudflare-Access resource_metadata="https://x/y"', SIGN_IN_SCHEME]) {
    answer(() => refusal(scheme));
    await expect(apiFetch("/api/x")).rejects.toBeInstanceOf(SignInExpiredError);
  }
  expect(told).toBe(2);
});

test("returns a provider's 401 as it is", async () => {
  answer(() => Response.json({ error: "bad key" }, { status: 401 }));
  expect((await apiFetch("/api/x")).status).toBe(401);
  answer(() => refusal("Bearer"));
  expect((await apiFetch("/api/x")).status).toBe(401);
});

test("the caption names the sign-in only when that is why, in both languages", () => {
  expect(requestFailureCaption(new TypeError("failed"), "— other —")).toBe("— other —");
  const caption = requestFailureCaption(new SignInExpiredError(), "— other —");
  expect(localizeCaption(makeT("en"), caption)).toBe(SIGN_IN_EXPIRED_CAPTION);
  expect(localizeCaption(makeT("ja"), caption)).toContain("ログイン");
});

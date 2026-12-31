import { describe, expect, test } from "bun:test";
import { type AccessToken, AWAKE_PATH, handle } from "./gate";

const PAGE = "<!doctype html><title>asleep</title>";
const HOST = "https://tsubaki.kikaigo.dev";
const HTML = { accept: "text/html,application/xhtml+xml" };

const answers = (status: number) => async () => new Response(`origin ${status}`, { status });

describe("page loads", () => {
  test("a stopped tunnel serves the asleep page, uncached", async () => {
    const res = await handle(new Request(`${HOST}/any`, { headers: HTML }), PAGE, {}, answers(530));
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe(PAGE);
  });

  test.each([200, 302, 404, 500, 502])("the app's own %i passes through", async (status) => {
    const original = new Response(null, { status });
    const res = await handle(new Request(HOST, { headers: HTML }), PAGE, {}, async () => original);
    expect(res).toBe(original);
  });
});

test("API calls keep the 530", async () => {
  const get = await handle(new Request(`${HOST}/api/account`), PAGE, {}, answers(530));
  expect(get.status).toBe(530);
  const post = new Request(`${HOST}/api/llm`, { method: "POST", headers: HTML, body: "{}" });
  expect((await handle(post, PAGE, {}, answers(530))).status).toBe(530);
});

describe("/_awake", () => {
  const TOKEN = { ACCESS_CLIENT_ID: "id.access", ACCESS_CLIENT_SECRET: "secret" };
  const ask = async (origin: (r: Request) => Promise<Response>, token: AccessToken = TOKEN) =>
    (await handle(new Request(HOST + AWAKE_PATH), PAGE, token, origin)).json();
  // Like the Access edge: without a valid token, the tunnel is never reached.
  const behindAccess = (tunnel: number) => async (r: Request) => {
    const known = r.headers.get("cf-access-client-secret") === TOKEN.ACCESS_CLIENT_SECRET;
    return new Response(null, { status: known ? tunnel : 401 });
  };

  test("probes the app's front page, not itself", async () => {
    const seen: string[] = [];
    await ask(async (r) => {
      seen.push(`${r.method} ${new URL(r.url).pathname}`);
      return new Response(null);
    });
    expect(seen).toEqual(["HEAD /"]);
  });

  test("is awake only once the app itself answers", async () => {
    expect(await ask(answers(200))).toEqual({ awake: true });
    expect(await ask(answers(502))).toEqual({ awake: false });
    expect(await ask(answers(530))).toEqual({ awake: false });
    expect(await ask(() => Promise.reject(new Error("lost")))).toEqual({ awake: false });
  });

  test("reaches the tunnel through Access with the service token", async () => {
    expect(await ask(behindAccess(200))).toEqual({ awake: true });
    expect(await ask(behindAccess(530))).toEqual({ awake: false });
  });

  test.each([302, 401, 403])("Access's own %i is not her", async (status) => {
    expect(await ask(answers(status))).toEqual({ awake: false });
  });

  test("without the whole token, sends none of it and stays asleep", async () => {
    let sent: string | null = "unset";
    const origin = async (r: Request) => {
      sent = r.headers.get("cf-access-client-id");
      return behindAccess(200)(r);
    };
    expect(await ask(origin, { ACCESS_CLIENT_ID: "id.access" })).toEqual({ awake: false });
    expect(sent).toBeNull();
  });

  test("keeps the token out of ordinary requests", async () => {
    let sent: string | null = "unset";
    await handle(new Request(HOST, { headers: HTML }), PAGE, TOKEN, async (r) => {
      sent = r.headers.get("cf-access-client-secret");
      return new Response(null);
    });
    expect(sent).toBeNull();
  });
});

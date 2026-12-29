import { describe, expect, test } from "bun:test";
import { AWAKE_PATH, handle } from "./gate";

const PAGE = "<!doctype html><title>asleep</title>";
const HOST = "https://tsubaki.kikaigo.dev";
const HTML = { accept: "text/html,application/xhtml+xml" };

const answers = (status: number) => async () => new Response(`origin ${status}`, { status });

describe("page loads", () => {
  test("a stopped tunnel serves the asleep page, uncached", async () => {
    const res = await handle(new Request(`${HOST}/any`, { headers: HTML }), PAGE, answers(530));
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe(PAGE);
  });

  test.each([200, 302, 404, 500, 502])("the app's own %i passes through", async (status) => {
    const original = new Response(null, { status });
    const res = await handle(new Request(HOST, { headers: HTML }), PAGE, async () => original);
    expect(res).toBe(original);
  });
});

test("API calls keep the 530", async () => {
  const get = await handle(new Request(`${HOST}/api/account`), PAGE, answers(530));
  expect(get.status).toBe(530);
  const post = new Request(`${HOST}/api/llm`, { method: "POST", headers: HTML, body: "{}" });
  expect((await handle(post, PAGE, answers(530))).status).toBe(530);
});

describe("/_awake", () => {
  const ask = async (origin: (r: Request) => Promise<Response>) =>
    (await handle(new Request(HOST + AWAKE_PATH), PAGE, origin)).json();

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
});

// Runs against the in-process record store (no ARCHIL_API_KEY in tests).

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { resolveEnvKey, resolveKey } from "./resolve";
import { readSecret, secretDates, writeSecret } from "./store";

const saved = {
  master: process.env.TSUBAKI_MASTER_KEY,
  archil: process.env.ARCHIL_API_KEY,
  xai: process.env.XAI_API_KEY,
  unlisted: process.env.UNLISTED_API_KEY,
};

beforeAll(() => {
  process.env.TSUBAKI_MASTER_KEY = randomBytes(32).toString("base64");
  delete process.env.ARCHIL_API_KEY;
  process.env.XAI_API_KEY = "server-xai";
  process.env.UNLISTED_API_KEY = "server-unlisted";
});

afterAll(() => {
  for (const [name, value] of [
    ["TSUBAKI_MASTER_KEY", saved.master],
    ["ARCHIL_API_KEY", saved.archil],
    ["XAI_API_KEY", saved.xai],
    ["UNLISTED_API_KEY", saved.unlisted],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const owner = { recordId: "owner", owner: true };
const guest = { recordId: "sub:guest", owner: false };

describe("key store", () => {
  test("saves, reads back and removes a key for one record only", async () => {
    await writeSecret("sub:a", "openai", "sk-a");
    expect(await readSecret("sub:a", "openai")).toBe("sk-a");
    expect(await readSecret("sub:b", "openai")).toBeUndefined();
    expect((await secretDates("sub:a")).openai).toBeGreaterThan(0);
    await writeSecret("sub:a", "openai", null);
    expect(await readSecret("sub:a", "openai")).toBeUndefined();
  });
});

describe("resolveKey", () => {
  test("an own key wins over the server key", async () => {
    await writeSecret("owner", "xai", "own-xai");
    expect(await resolveKey("xai", owner)).toBe("own-xai");
    await writeSecret("owner", "xai", null);
    expect(await resolveKey("xai", owner)).toBe("server-xai");
  });

  test("only an owner falls back to the server key", async () => {
    expect(await resolveKey("xai", guest)).toBeUndefined();
    await writeSecret(guest.recordId, "xai", "guest-xai");
    expect(await resolveKey("xai", guest)).toBe("guest-xai");
  });

  test("catalog env keys: store providers resolve, others are owner-only", async () => {
    expect(await resolveEnvKey("XAI_API_KEY", owner)).toBe("server-xai");
    expect(await resolveEnvKey("UNLISTED_API_KEY", owner)).toBe("server-unlisted");
    expect(await resolveEnvKey("UNLISTED_API_KEY", guest)).toBeUndefined();
  });
});

describe("concurrent writes", () => {
  test("two saves to one record both survive", async () => {
    await Promise.all([
      writeSecret("sub:race", "openai", "sk-1"),
      writeSecret("sub:race", "firecrawl-oauth", "{}"),
    ]);
    expect(await readSecret("sub:race", "openai")).toBe("sk-1");
    expect(await readSecret("sub:race", "firecrawl-oauth")).toBe("{}");
  });
});

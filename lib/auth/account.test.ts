// Runs against the in-process record store (no ARCHIL_API_KEY in tests).

import { describe, expect, test } from "bun:test";
import { adoptVisitorId, loadAccount } from "./account";

const LEGACY = "tsubaki-22222222-2222-4222-8222-222222222222";
const LEGACY_2 = "tsubaki-33333333-3333-4333-8333-333333333333";

describe("adoptVisitorId", () => {
  test("two browsers racing: exactly one wins", async () => {
    const results = await Promise.all([
      adoptVisitorId("race-account", LEGACY),
      adoptVisitorId("race-account", LEGACY_2),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await loadAccount("race-account")).visitorId).toBe(results.find(Boolean)!.visitorId);
  });

  test("an id another account holds can't be adopted", async () => {
    const other = await loadAccount("someone-else");
    expect(await adoptVisitorId("newcomer", other.visitorId)).toBeNull();
    expect((await loadAccount("newcomer")).visitorId).not.toBe(other.visitorId);
  });

  test("an id adopted by one account can't be adopted by another", async () => {
    const id = "tsubaki-44444444-4444-4444-8444-444444444444";
    expect(await adoptVisitorId("first", id)).not.toBeNull();
    expect(await adoptVisitorId("second", id)).toBeNull();
  });
});

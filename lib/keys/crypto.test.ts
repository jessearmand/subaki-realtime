import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { masterKey, open, seal } from "./crypto";

const key = randomBytes(32);

describe("seal / open", () => {
  test("opens what it sealed, for the same context", () => {
    const sealed = seal("sk-test-123", "owner:openai", key);
    expect(sealed.ciphertext).not.toContain("sk-test");
    expect(open(sealed, "owner:openai", key)).toBe("sk-test-123");
  });

  test("refuses another record or provider", () => {
    const sealed = seal("sk-test-123", "owner:openai", key);
    expect(open(sealed, "owner:xai", key)).toBeNull();
    expect(open(sealed, "sub:abc:openai", key)).toBeNull();
  });

  test("refuses another master key and tampered ciphertext", () => {
    const sealed = seal("sk-test-123", "owner:openai", key);
    expect(open(sealed, "owner:openai", randomBytes(32))).toBeNull();
    const bytes = Buffer.from(sealed.ciphertext, "base64");
    bytes[0] ^= 1;
    expect(
      open({ ...sealed, ciphertext: bytes.toString("base64") }, "owner:openai", key),
    ).toBeNull();
  });

  test("uses a fresh IV each time", () => {
    expect(seal("x", "c", key).iv).not.toBe(seal("x", "c", key).iv);
  });
});

describe("masterKey", () => {
  test("needs exactly 32 bytes of base64", () => {
    const saved = process.env.TSUBAKI_MASTER_KEY;
    process.env.TSUBAKI_MASTER_KEY = randomBytes(32).toString("base64");
    expect(masterKey()?.length).toBe(32);
    process.env.TSUBAKI_MASTER_KEY = randomBytes(16).toString("base64");
    expect(masterKey()).toBeNull();
    delete process.env.TSUBAKI_MASTER_KEY;
    expect(masterKey()).toBeNull();
    if (saved !== undefined) process.env.TSUBAKI_MASTER_KEY = saved;
  });
});

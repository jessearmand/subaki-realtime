import { describe, expect, test } from "bun:test";
import { LM_BACKENDS, LM_MODELS, lmExtraBody, resolveLmModel } from "./lm-config";

describe("LM catalog", () => {
  test("ids are unique and every model names a known backend", () => {
    expect(new Set(LM_MODELS.map((m) => m.id)).size).toBe(LM_MODELS.length);
    for (const m of LM_MODELS) expect(LM_BACKENDS[m.backend]).toBeDefined();
  });

  test("a saved id that has left the catalog resolves to the default", () => {
    expect(resolveLmModel("no-such-model")).toBe(resolveLmModel());
  });
});

describe("lmExtraBody", () => {
  test("a model without its own fields gets its backend's", () => {
    for (const m of LM_MODELS.filter((x) => !x.extraBody)) {
      expect(lmExtraBody(m.backend, m.model)).toEqual(LM_BACKENDS[m.backend].extraBody ?? {});
    }
  });

  test("a model's own fields win over its backend's", () => {
    for (const m of LM_MODELS.filter((x) => x.extraBody)) {
      expect(lmExtraBody(m.backend, m.model)).toMatchObject(m.extraBody!);
    }
  });

  test("an unknown model or backend adds nothing of its own", () => {
    expect(lmExtraBody("mistral", "no-such-model")).toEqual({});
    expect(lmExtraBody("no-such-backend", "x")).toEqual({});
  });
});

import { describe, expect, test } from "bun:test";
import { accessSetting, normalizeTeamDomain, verifyAccessJwt } from "./access-jwt";
import { adopt, newAccount } from "./account";
import {
  DEV_IDENTITY,
  OWNER_RECORD_ID,
  devIdentityOrRefuse,
  identityFromClaims,
  ownerEmails,
} from "./user";

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;
const VISITOR = "tsubaki-00000000-0000-4000-8000-000000000000";

describe("access settings", () => {
  test("off when neither value is set", () => {
    expect(accessSetting(env({})).state).toBe("off");
  });

  test("broken when only one is set: nobody gets in", () => {
    expect(accessSetting(env({ CF_ACCESS_AUD: "abc" }))).toEqual({
      state: "broken",
      missing: "CF_ACCESS_TEAM_DOMAIN",
    });
    expect(accessSetting(env({ CF_ACCESS_TEAM_DOMAIN: "t.cloudflareaccess.com" })).state).toBe(
      "broken",
    );
  });

  test("on, with the team domain normalized", () => {
    expect(
      accessSetting(
        env({ CF_ACCESS_TEAM_DOMAIN: "t.cloudflareaccess.com/", CF_ACCESS_AUD: "abc" }),
      ),
    ).toEqual({
      state: "on",
      config: { teamDomain: "https://t.cloudflareaccess.com", aud: "abc" },
    });
  });

  test("refuses a team domain that isn't a bare https origin", () => {
    expect(normalizeTeamDomain("http://t.cloudflareaccess.com")).toBeNull();
    expect(normalizeTeamDomain("https://t.cloudflareaccess.com/cdn-cgi")).toBeNull();
  });

  test("a missing or malformed token has no claims", async () => {
    const config = { teamDomain: "https://t.cloudflareaccess.com", aud: "abc" };
    expect(await verifyAccessJwt(null, config)).toBeNull();
    expect(await verifyAccessJwt("not-a-jwt", config)).toBeNull();
  });
});

describe("identity", () => {
  const owners = ownerEmails(env({ TSUBAKI_OWNER_EMAILS: "Me@Example.com, other@example.com" }));

  test("an owner email shares the owner record", () => {
    const id = identityFromClaims({ sub: "s1", email: "me@example.com" }, owners);
    expect(id.owner).toBe(true);
    expect(id.recordId).toBe(OWNER_RECORD_ID);
  });

  test("anyone else gets a record of their own and no server keys", () => {
    const id = identityFromClaims({ sub: "s2", email: "guest@example.com" }, owners);
    expect(id.owner).toBe(false);
    expect(id.recordId).toBe("sub:s2");
  });

  test("no owner list means no owners", () => {
    expect(
      identityFromClaims({ sub: "s1", email: "me@example.com" }, ownerEmails(env({}))).owner,
    ).toBe(false);
  });

  test("the dev user exists outside production only", () => {
    expect(devIdentityOrRefuse(env({ NODE_ENV: "development" }))).toEqual(DEV_IDENTITY);
    expect(devIdentityOrRefuse(env({ NODE_ENV: "production" }))).toBeNull();
  });
});

describe("account adoption", () => {
  test("the first browser's id is adopted once", () => {
    const fresh = newAccount();
    const adopted = adopt(fresh, VISITOR);
    expect(adopted?.visitorId).toBe(VISITOR);
    expect(adopted?.adopted).toBe(true);
    expect(adopt(adopted!, "tsubaki-11111111-1111-4111-8111-111111111111")).toBeNull();
  });

  test("a malformed id is refused", () => {
    expect(adopt(newAccount(), "tsubaki-nope")).toBeNull();
  });
});

import { describe, expect, it } from "bun:test";

import type { Asked } from "../../scripts/admin/target.ts";
import { fileFor, findTarget } from "../../scripts/admin/target.ts";

const SECRET = "a-long-enough-secret";

const asked = (fields: Partial<Asked>): Asked => ({
  env: {},
  live: false,
  to: undefined,
  vars: { ADMIN_SECRET: SECRET },
  ...fields,
});

const whyNot = (fields: Partial<Asked>): string => {
  const found = findTarget(asked(fields));

  return found.ok ? "found" : found.why;
};

const originOf = (fields: Partial<Asked>): string => {
  const found = findTarget(asked(fields));

  return found.ok ? found.target.origin : found.why;
};

describe("the Bigfish the admin commands ask", () => {
  it("is the one on this machine unless another is named", () => {
    expect(findTarget(asked({}))).toStrictEqual({
      ok: true,
      target: { origin: "http://localhost:8787", secret: SECRET },
    });
    expect(fileFor(false)).toBe(".dev.vars");
  });

  it("is on whichever port the world has been moved to", () => {
    const moved = { ADMIN_SECRET: SECRET, WORLD_PORT: "8799" };

    expect(originOf({ vars: moved })).toBe("http://localhost:8799");
    expect(originOf({ env: { WORLD_PORT: "8798" }, vars: moved })).toBe(
      "http://localhost:8798"
    );
  });

  it("is the deployed one when that is asked for, from its own file", () => {
    const live = { ADMIN_SECRET: SECRET, PIKKU_URL: "https://bigfish.example" };

    expect(fileFor(true)).toBe(".env.live");
    expect(originOf({ live: true, vars: live })).toBe(
      "https://bigfish.example"
    );
    expect(whyNot({ live: true })).toBe(
      "Say where the deployed Bigfish is: set PIKKU_URL in .env.live, or pass --to."
    );
  });

  it("is wherever it is told, which comes before anything in a file", () => {
    const filed = { ADMIN_SECRET: SECRET, PIKKU_URL: "https://filed.example" };
    const env = { PIKKU_URL: "https://env.example" };
    const live = true;

    expect([
      originOf({ live, vars: filed }),
      originOf({ env, live, vars: filed }),
      originOf({
        env,
        live,
        to: "https://told.example/admin?x=1",
        vars: filed,
      }),
    ]).toStrictEqual([
      "https://filed.example",
      "https://env.example",
      "https://told.example",
    ]);
  });

  it("is only this machine's unless the deployed one is asked for", () => {
    const elsewhere =
      "https://bigfish.example is not on this machine. Add --live to ask it, with its ADMIN_SECRET in .env.live.";

    expect([
      whyNot({ to: "https://bigfish.example" }),
      whyNot({ env: { PIKKU_URL: "https://bigfish.example" } }),
      whyNot({
        vars: { ADMIN_SECRET: SECRET, PIKKU_URL: "https://bigfish.example" },
      }),
    ]).toStrictEqual([elsewhere, elsewhere, elsewhere]);
    expect(whyNot({ live: true, to: "http://localhost:8787" })).toBe("found");
  });

  it("has to be given whole, with how it is reached in front", () => {
    expect([
      whyNot({ to: "localhost:8787" }),
      whyNot({ live: true, to: "bigfish.example" }),
      whyNot({ to: "not an address" }),
      whyNot({ to: "https://" }),
    ]).toStrictEqual([
      "localhost:8787 is not an address. Give it whole, as in https://your-bigfish.example.",
      "bigfish.example is not an address. Give it whole, as in https://your-bigfish.example.",
      "not an address is not an address. Give it whole, as in https://your-bigfish.example.",
      "https:// is not an address. Give it whole, as in https://your-bigfish.example.",
    ]);
  });
});

describe("the admin secret", () => {
  it("only goes over https, or to this machine", () => {
    expect([
      whyNot({ to: "http://127.0.0.1:8787" }),
      whyNot({ to: "http://[::1]:8787" }),
      whyNot({ to: "http://pikku.localhost:8787" }),
      whyNot({ live: true, to: "https://bigfish.example" }),
    ]).toStrictEqual(["found", "found", "found", "found"]);
    expect([
      whyNot({ live: true, to: "http://bigfish.example" }),
      whyNot({ to: "ftp://localhost" }),
    ]).toStrictEqual([
      "http://bigfish.example is not asked: the admin secret only goes over https, or to this machine.",
      "ftp://localhost is not asked: the admin secret only goes over https, or to this machine.",
    ]);
  });

  it("is not sent, nor repeated, with a line break or the like in it", () => {
    const wrapped = "the-first-line-of-it\nand-the-second";
    const why = whyNot({ vars: { ADMIN_SECRET: wrapped } });

    expect(why).toBe(
      "The admin secret has a line break in it, or another character that cannot be sent. Set ADMIN_SECRET on one line."
    );
    expect(
      whyNot({ vars: { ADMIN_SECRET: "a-secret\u007Fwith-a-delete" } })
    ).toBe(why);
    // One at the end is only how the file was written, and is left off.
    expect(whyNot({ vars: { ADMIN_SECRET: `${SECRET}\n` } })).toBe("found");
  });

  it("comes from the environment before the file, and has to be there", () => {
    const found = findTarget(
      asked({ env: { ADMIN_SECRET: "the-environment's-own" } })
    );

    expect(found).toMatchObject({
      target: { secret: "the-environment's-own" },
    });
    expect([
      whyNot({ vars: {} }),
      whyNot({ vars: { ADMIN_SECRET: "  " } }),
      whyNot({ live: true, to: "https://bigfish.example", vars: {} }),
    ]).toStrictEqual([
      "There is no admin secret to ask with. Set ADMIN_SECRET in .dev.vars.",
      "There is no admin secret to ask with. Set ADMIN_SECRET in .dev.vars.",
      "There is no admin secret to ask with. Set ADMIN_SECRET in .env.live.",
    ]);
  });
});

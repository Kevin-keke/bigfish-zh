import { describe, expect, it } from "bun:test";

import type { AdminWorld } from "../../src/server/admin-routes.ts";
import { answerAdmin, isAdminPath } from "../../src/server/admin-routes.ts";
import type {
  AdminGift,
  AdminPage,
  Configured,
  TestTold,
} from "../../src/world/admin.ts";

const SECRET = "a-long-enough-secret";
const ORIGIN = "http://bigfish.test";

/** A page with only what these tests look at in it. */
const pageWith = (paused: boolean): AdminPage =>
  // SAFETY: the routes hand a page on as it is, and read nothing in it.
  ({ paused: paused ? { since: 1 } : null }) as AdminPage;

/** What comes of changing how the island runs: the page as it then is. */
const CONFIGURED: Configured = { ok: true, page: pageWith(false) };

/** What comes of asking for a daily limit that is no limit at all. */
const REFUSED: Configured = { ok: false, why: "budget" };

/** A note Bigfish kept, as an admin is shown it. */
const A_GIFT: AdminGift = {
  caption: null,
  from: "Sam",
  id: "a-gift",
  kind: "note",
  leftAt: 1,
  note: "Hello!",
  pictured: false,
  place: "jetty",
  shown: true,
  state: "kept",
};

const TAKEN: TestTold = { ok: true };

/** Why the pretend world will not remove a thing, by the thing's ID. */
const NOT_REMOVED: ReadonlyMap<string, "removed" | "refused"> = new Map([
  ["a-gone-gift", "removed"],
  ["a-refused-try", "refused"],
]);

/**
 * A pretend world that keeps a note of what it was asked. What comes of
 * sending a test line is as given: taken, unless told otherwise.
 */
const pretend = (told: TestTold = TAKEN, setting: Configured = CONFIGURED) => {
  const asked: string[] = [];

  const world: AdminWorld = {
    configure: (asked_for) => {
      asked.push(`settings: ${JSON.stringify(asked_for)}`);

      return Promise.resolve(setting);
    },
    listGifts: (limit) => {
      asked.push(`gifts: ${limit}`);

      return Promise.resolve({ gifts: [A_GIFT], total: 1 });
    },
    lookBackOnX: (hours) => {
      asked.push(`look back: ${hours}`);

      if (!told.ok) {
        return Promise.resolve({ ok: false, why: "off" });
      }

      return Promise.resolve(
        Number.isInteger(hours)
          ? { from: 1000, ok: true, until: 2000 }
          : { ok: false, why: "hours" }
      );
    },
    pause: () => {
      asked.push("pause");

      return Promise.resolve(pageWith(true));
    },
    placeEvent: (text) => {
      asked.push(`event: ${text}`);

      return Promise.resolve(
        text === "" ? { ok: false, why: "empty" } : { ok: true, text }
      );
    },
    readAdmin: () => {
      asked.push("read");

      return Promise.resolve(pageWith(false));
    },
    removeGift: (id) => {
      asked.push(`remove: ${id}`);

      if (id === A_GIFT.id) {
        return Promise.resolve({ gift: A_GIFT, lines: 1, ok: true });
      }

      return Promise.resolve({
        ok: false,
        why: NOT_REMOVED.get(id) ?? "unknown",
      });
    },
    resume: () => {
      asked.push("resume");

      return Promise.resolve(pageWith(false));
    },
    testAlert: () => {
      asked.push("alert");

      return Promise.resolve(told);
    },
    connectX: (origin) => {
      asked.push(`connect: ${origin}`);

      return Promise.resolve(
        told.ok
          ? { ok: true, url: "https://x.com/i/oauth2/authorize?state=a-ticket" }
          : { ok: false, why: "off" }
      );
    },
    disconnectX: () => {
      asked.push("disconnect");

      return Promise.resolve(pageWith(false));
    },
  };

  return { asked, find: () => Promise.resolve(world) };
};

interface Asking {
  method?: string;
  secret?: string | null;
  body?: string;
}

const ask = (path: string, asking: Asking = {}): Request =>
  new Request(`${ORIGIN}${path}`, {
    body: asking.body,
    headers:
      asking.secret === null
        ? {}
        : { Authorization: `Bearer ${asking.secret ?? SECRET}` },
    method: asking.method ?? "GET",
  });

describe("the admin page's requests", () => {
  it("are the ones under its own path", () => {
    expect(isAdminPath("/api/admin")).toBeTruthy();
    expect(isAdminPath("/api/admin/pause")).toBeTruthy();
    expect(isAdminPath("/api/administrator")).toBeFalsy();
    expect(isAdminPath("/api/gifts")).toBeFalsy();
  });

  it("are answered for whoever carries the secret, and never kept", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin";
    const shown = await answerAdmin(ask(path), path, SECRET, find);

    expect(shown.status).toBe(200);
    expect(shown.headers.get("Cache-Control")).toBe("no-store");
    await expect(shown.json()).resolves.toStrictEqual({ paused: null });
    expect(asked).toStrictEqual(["read"]);
  });

  it("are turned away without it, before the world is looked for", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin/pause";
    const none = ask(path, { method: "POST", secret: null });

    const wrong = ask(path, {
      method: "POST",
      secret: "not-the-secret-at-all",
    });

    const answers = await Promise.all([
      answerAdmin(none, path, SECRET, find),
      answerAdmin(wrong, path, SECRET, find),
    ]);

    expect(answers.map((answer) => answer.status)).toStrictEqual([401, 401]);
    expect(answers[0]?.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(asked).toStrictEqual([]);
  });

  it("are not there at all when no secret is set", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin";

    const answers = await Promise.all([
      answerAdmin(ask(path), path, undefined, find),
      answerAdmin(ask(path, { secret: "short" }), path, "short", find),
    ]);

    expect(answers.map((answer) => answer.status)).toStrictEqual([404, 404]);
    expect(asked).toStrictEqual([]);
  });
});

describe("what the admin page can ask for", () => {
  it("is to pause and to resume", async () => {
    const { asked, find } = pretend();
    const post = { method: "POST" };

    const paused = await answerAdmin(
      ask("/api/admin/pause", post),
      "/api/admin/pause",
      SECRET,
      find
    );

    const resumed = await answerAdmin(
      ask("/api/admin/resume", post),
      "/api/admin/resume",
      SECRET,
      find
    );

    await expect(paused.json()).resolves.toStrictEqual({
      paused: { since: 1 },
    });
    await expect(resumed.json()).resolves.toStrictEqual({ paused: null });
    expect(asked).toStrictEqual(["pause", "resume"]);
  });

  it("is for how fast the clock runs, and what a day may cost", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin/settings";

    const changing = (body: string): Promise<Response> =>
      answerAdmin(ask(path, { body, method: "POST" }), path, SECRET, find);

    const both = await changing('{"clockScale":60,"budget":2}');
    const one = await changing('{"clockScale":null}');
    const nothing = await changing("not json");

    expect([both.status, one.status, nothing.status]).toStrictEqual([
      200, 200, 200,
    ]);
    expect(both.headers.get("Cache-Control")).toBe("no-store");
    await expect(both.json()).resolves.toStrictEqual({ paused: null });
    expect(asked).toStrictEqual([
      'settings: {"budget":2,"clockScale":60}',
      'settings: {"clockScale":null}',
      "settings: {}",
    ]);
  });

  it("says which of the two was no good, and changes neither", async () => {
    const { asked, find } = pretend(TAKEN, REFUSED);
    const path = "/api/admin/settings";

    const refused = await answerAdmin(
      ask(path, { body: '{"clockScale":60,"budget":-1}', method: "POST" }),
      path,
      SECRET,
      find
    );

    expect(refused.status).toBe(422);
    await expect(refused.json()).resolves.toStrictEqual({
      ok: false,
      why: "budget",
    });
    expect(asked).toStrictEqual(['settings: {"budget":-1,"clockScale":60}']);
  });

  it("is for something to happen, in words", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin/event";

    const said = ask(path, {
      body: JSON.stringify({ text: "A crate washed up." }),
      method: "POST",
    });

    const unsaid = ask(path, { body: "not json", method: "POST" });

    const unworded = ask(path, {
      body: JSON.stringify({ text: 12 }),
      method: "POST",
    });

    const done = await answerAdmin(said, path, SECRET, find);
    const refused = await answerAdmin(unsaid, path, SECRET, find);
    const wordless = await answerAdmin(unworded, path, SECRET, find);

    expect([done.status, refused.status, wordless.status]).toStrictEqual([
      200, 422, 422,
    ]);
    await expect(done.json()).resolves.toStrictEqual({
      ok: true,
      text: "A crate washed up.",
    });
    expect(asked).toStrictEqual([
      "event: A crate washed up.",
      "event: ",
      "event: ",
    ]);
  });

  it("takes a request that breaks off part-way as saying nothing", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin/event";

    const broken = new Request(`${ORIGIN}${path}`, {
      body: new ReadableStream({
        start: (controller) => {
          controller.error(new Error("The line dropped."));
        },
      }),
      headers: { Authorization: `Bearer ${SECRET}` },
      method: "POST",
    });

    const refused = await answerAdmin(broken, path, SECRET, find);

    expect(refused.status).toBe(422);
    await expect(refused.json()).resolves.toStrictEqual({
      ok: false,
      why: "empty",
    });
    expect(asked).toStrictEqual(["event: "]);
  });

  it("is for the latest gifts, twenty of them unless told how many", async () => {
    const path = "/api/admin/gifts";

    /** What the world is asked for when the request ends this way. */
    const askedBy = async (query: string): Promise<string[]> => {
      const { asked, find } = pretend();
      await answerAdmin(ask(`${path}${query}`), path, SECRET, find);

      return asked;
    };

    const { find } = pretend();
    const shown = await answerAdmin(ask(path), path, SECRET, find);

    expect(shown.status).toBe(200);
    expect(shown.headers.get("Cache-Control")).toBe("no-store");
    await expect(shown.json()).resolves.toStrictEqual({
      gifts: [A_GIFT],
      total: 1,
    });
    await expect(
      Promise.all(
        ["", "?limit=5", "?limit=5000", "?limit=some", "?limit=-3"].map(
          (query) => askedBy(query)
        )
      )
    ).resolves.toStrictEqual([
      ["gifts: 20"],
      ["gifts: 5"],
      ["gifts: 100"],
      ["gifts: 20"],
      ["gifts: 20"],
    ]);
  });

  it("is for a gift to be removed, by its ID", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin/gifts/remove";

    const removing = (body: string): Promise<Response> =>
      answerAdmin(ask(path, { body, method: "POST" }), path, SECRET, find);

    const done = await removing(JSON.stringify({ id: "a-gift" }));
    const again = await removing(JSON.stringify({ id: "a-gone-gift" }));
    const refused = await removing(JSON.stringify({ id: "a-refused-try" }));
    const unknown = await removing(JSON.stringify({ id: "no-such-gift" }));
    const unnamed = await removing("not json");

    expect([
      done.status,
      again.status,
      refused.status,
      unknown.status,
      unnamed.status,
    ]).toStrictEqual([200, 409, 409, 404, 404]);
    await expect(refused.json()).resolves.toStrictEqual({
      ok: false,
      why: "refused",
    });
    await expect(done.json()).resolves.toStrictEqual({
      gift: A_GIFT,
      lines: 1,
      ok: true,
    });
    await expect(again.json()).resolves.toStrictEqual({
      ok: false,
      why: "removed",
    });
    expect(asked).toStrictEqual([
      "remove: a-gift",
      "remove: a-gone-gift",
      "remove: a-refused-try",
      "remove: no-such-gift",
      "remove: ",
    ]);
  });

  it("is for a test line to be sent where word of trouble goes", async () => {
    const answers = await Promise.all(
      [
        pretend(),
        pretend({ ok: false, why: "off" }),
        pretend({ ok: false, why: "unsent" }),
      ].map(async ({ asked, find }) => {
        const answer = await answerAdmin(
          ask("/api/admin/alert", { method: "POST" }),
          "/api/admin/alert",
          SECRET,
          find
        );

        return { asked, body: await answer.json(), status: answer.status };
      })
    );

    expect(answers.map(({ status }) => status)).toStrictEqual([200, 409, 502]);
    expect(answers.map(({ body }) => body)).toStrictEqual([
      { ok: true },
      { ok: false, why: "off" },
      { ok: false, why: "unsent" },
    ]);
    expect(answers.map(({ asked }) => asked)).toStrictEqual([
      ["alert"],
      ["alert"],
      ["alert"],
    ]);
  });

  it("is for a sign-in to X to be begun, from the address it was asked at", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin/x/connect";

    const begun = await answerAdmin(
      ask(path, { method: "POST" }),
      path,
      SECRET,
      find
    );

    expect(begun.status).toBe(200);
    expect(begun.headers.get("Cache-Control")).toBe("no-store");
    await expect(begun.json()).resolves.toStrictEqual({
      ok: true,
      url: "https://x.com/i/oauth2/authorize?state=a-ticket",
    });
    expect(asked).toStrictEqual([`connect: ${ORIGIN}`]);
  });

  it("says so when a sign-in cannot be begun, since X is not set up", async () => {
    const { find } = pretend({ ok: false, why: "off" });
    const path = "/api/admin/x/connect";

    const refused = await answerAdmin(
      ask(path, { method: "POST" }),
      path,
      SECRET,
      find
    );

    expect(refused.status).toBe(409);
    await expect(refused.json()).resolves.toStrictEqual({
      ok: false,
      why: "off",
    });
  });

  it("is for Bigfish to read back over what was written before it was signed in", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin/x/look-back";
    const hours = (body: string) => ask(path, { body, method: "POST" });
    const agreed = await answerAdmin(hours('{"hours":3}'), path, SECRET, find);
    const words = await answerAdmin(hours('{"hours":"3"}'), path, SECRET, find);
    const none = await answerAdmin(hours("not JSON"), path, SECRET, find);

    expect([agreed.status, words.status, none.status]).toStrictEqual([
      200, 422, 422,
    ]);
    expect(agreed.headers.get("Cache-Control")).toBe("no-store");
    await expect(agreed.json()).resolves.toStrictEqual({
      from: 1000,
      ok: true,
      until: 2000,
    });
    await expect(words.json()).resolves.toStrictEqual({
      ok: false,
      why: "hours",
    });
    expect(asked).toStrictEqual([
      "look back: 3",
      "look back: NaN",
      "look back: NaN",
    ]);
  });

  it("says so when there is nothing to read back over, since Bigfish is not signed in", async () => {
    const { find } = pretend({ ok: false, why: "off" });
    const path = "/api/admin/x/look-back";

    const refused = await answerAdmin(
      ask(path, { body: '{"hours":3}', method: "POST" }),
      path,
      SECRET,
      find
    );

    expect(refused.status).toBe(409);
    await expect(refused.json()).resolves.toStrictEqual({
      ok: false,
      why: "off",
    });
  });

  it("is for Bigfish to be signed out of X, and shows the page as it then is", async () => {
    const { asked, find } = pretend();
    const path = "/api/admin/x/disconnect";

    const done = await answerAdmin(
      ask(path, { method: "POST" }),
      path,
      SECRET,
      find
    );

    const got = await answerAdmin(ask(path), path, SECRET, find);

    expect(done.status).toBe(200);
    await expect(done.json()).resolves.toStrictEqual({ paused: null });
    expect(got.status).toBe(404);
    expect(asked).toStrictEqual(["disconnect"]);
  });

  it("is nothing else", async () => {
    const { asked, find } = pretend();

    const answers = await Promise.all([
      answerAdmin(ask("/api/admin/pause"), "/api/admin/pause", SECRET, find),
      answerAdmin(
        ask("/api/admin", { method: "POST" }),
        "/api/admin",
        SECRET,
        find
      ),
      answerAdmin(
        ask("/api/admin/delete", { method: "POST" }),
        "/api/admin/delete",
        SECRET,
        find
      ),
      answerAdmin(
        ask("/api/admin/gifts", { method: "POST" }),
        "/api/admin/gifts",
        SECRET,
        find
      ),
      answerAdmin(
        ask("/api/admin/gifts/remove"),
        "/api/admin/gifts/remove",
        SECRET,
        find
      ),
    ]);

    expect(answers.map((answer) => answer.status)).toStrictEqual([
      404, 404, 404, 404, 404,
    ]);
    expect(asked).toStrictEqual([]);
  });
});

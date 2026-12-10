import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { act } from "react";

import type { AdminTools, Door } from "../../../src/client/admin/use-admin.ts";
import { useAdmin } from "../../../src/client/admin/use-admin.ts";
import type { AdminPage, HappeningAnswer } from "../../../src/world/admin.ts";
import { asked, draw, serve, withPage } from "../page.ts";
import type { Island } from "./island.ts";
import { NOW, QUIET, SECRET, X_ASKS, hear, islandWith } from "./island.ts";

withPage();

const LOCKED: Door = { status: "locked", why: "none" };

/** What the hook gave each time the page was drawn, latest last. */
const seen: AdminTools[] = [];

/** A page with nothing on it, which keeps what an admin has to work with. */
const Watcher = (): null => {
  seen.push(useAdmin());

  return null;
};

/** What an admin has to work with now. */
const tools = (): AdminTools => {
  const latest = seen.at(-1);

  if (!latest) {
    throw new Error("No page has been drawn yet.");
  }

  return latest;
};

/** How far the page has got. */
const door = (): Door => tools().door;

/** What the island last told the page, if the page is open. */
const shown = (): AdminPage | null => {
  const now = door();

  return now.status === "open" ? now.page : null;
};

/** Something the page has asked to have done again and again. */
interface Round {
  again: () => void;
  every: number;
  stopped: boolean;
}

/** Everything the page has asked to have done again and again, in order. */
const rounds: Round[] = [];

/** What the tests stand in for, for the length of each. */
const STOOD_IN = ["setInterval", "clearInterval"] as const;

/** What was under those names before a test, to put back after it. */
const own = new Map<
  (typeof STOOD_IN)[number],
  PropertyDescriptor | undefined
>();

/**
 * Stands in for the browser's way of doing something again and again, so
 * that a test need not wait: it says itself when the time has come round.
 */
const standInForRounds = (): void => {
  Object.defineProperty(globalThis, "setInterval", {
    configurable: true,
    value: (again: () => void, every: number): number => {
      rounds.push({ again, every, stopped: false });

      return rounds.length;
    },
  });

  Object.defineProperty(globalThis, "clearInterval", {
    configurable: true,
    value: (id: number): void => {
      const round = rounds[id - 1];

      if (round) {
        round.stopped = true;
      }
    },
  });
};

/** Draws a page that asks the island given, and gives what it is drawn in. */
const begin = async (island: Island): Promise<HTMLElement> => {
  serve(island.answer);

  return await draw(<Watcher />);
};

/** Tries a secret, without waiting for the island to answer. */
const tryIt = async (secret: string): Promise<void> => {
  await act(() => {
    tools().open(secret);
  });
};

/** Tries a secret, and waits for the island's answer. */
const open = async (island: Island, secret: string): Promise<void> => {
  await tryIt(secret);
  await hear(island);
};

/** Has the time come round for everything the page is still doing again. */
const comeRound = async (island: Island): Promise<void> => {
  await act(() => {
    for (const round of rounds) {
      if (!round.stopped) {
        round.again();
      }
    }
  });

  await hear(island);
};

/** Pauses or resumes Bigfish, and waits for the island's answer. */
const change = async (
  island: Island,
  how: "pause" | "resume"
): Promise<void> => {
  const changing = tools()[how]();
  await hear(island);
  await changing;
};

/** Asks for something to happen, and gives the island's answer. */
const happen = async (
  island: Island,
  text: string
): Promise<HappeningAnswer | null> => {
  const answering = tools().happen(text);
  await hear(island);

  return await answering;
};

/** An island on which Bigfish has a name on X, and is signed in under it or not. */
const onX = (signedIn: boolean): AdminPage => ({
  ...QUIET,
  x: {
    account: signedIn ? { handle: "bigfish_world", since: NOW - 60_000 } : null,
    handle: "bigfish_world",
    posts: 0,
    read: 0,
    replies: 0,
    trouble: null,
    waiting: 0,
  },
});

/** Asks to begin a sign-in to X, and gives the address the island answers with. */
const connect = async (island: Island): Promise<string | null> => {
  const answering = tools().connectX();
  await hear(island);

  return await answering;
};

beforeEach(() => {
  for (const name of STOOD_IN) {
    own.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }

  standInForRounds();
});

afterEach(() => {
  for (const [name, was] of own) {
    if (was) {
      Object.defineProperty(globalThis, name, was);
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  }

  rounds.length = 0;
  seen.length = 0;
});

describe("the door of the admin page", () => {
  it("is locked, and asks the island nothing, until a secret is given", async () => {
    await begin(islandWith());

    expect(door()).toStrictEqual(LOCKED);
    expect(asked).toHaveLength(0);
    expect(rounds).toHaveLength(0);
  });

  it("opens with the secret, on what the island says of itself", async () => {
    const island = islandWith();
    await begin(island);
    await tryIt(SECRET);
    const waiting = door();
    await hear(island);

    expect(waiting).toStrictEqual({ status: "opening" });
    expect(door()).toStrictEqual({ lost: false, page: QUIET, status: "open" });
  });

  it("stays locked on a secret that is not the island's, and forgets it", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, "a-guess-that-is-not-the-secret");
    await tools().pause();

    expect(door()).toStrictEqual({ status: "locked", why: "wrong" });
    expect(rounds.every((round) => round.stopped)).toBeTruthy();
    expect(asked).toHaveLength(1);
  });

  it("says there is no admin page on an island that has no secret set", async () => {
    const island = islandWith();
    island.secret = undefined;
    await begin(island);
    await open(island, SECRET);

    expect(door()).toStrictEqual({ status: "locked", why: "off" });
    expect(rounds.every((round) => round.stopped)).toBeTruthy();
  });

  it("says the island could not be reached, and opens once it can be", async () => {
    const island = islandWith();
    island.trouble = "away";
    await begin(island);
    await open(island, SECRET);
    const away = door();
    island.trouble = "none";
    await comeRound(island);

    expect(away).toStrictEqual({ status: "locked", why: "failed" });
    expect(door()).toStrictEqual({ lost: false, page: QUIET, status: "open" });
  });

  it("takes an answer it can make nothing of as the island being away", async () => {
    const island = islandWith();
    island.trouble = "broken";
    await begin(island);
    await open(island, SECRET);

    expect(door()).toStrictEqual({ status: "locked", why: "failed" });
    expect(rounds.map((round) => round.stopped)).toStrictEqual([false]);
  });

  it("locks again when asked to, and stops asking the island", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    await act(() => {
      tools().lock();
    });
    await comeRound(island);

    expect(door()).toStrictEqual(LOCKED);
    expect(rounds.map((round) => round.stopped)).toStrictEqual([true]);
    expect(asked).toHaveLength(1);
  });

  it("asks the island again at once when the same secret is tried a second time", async () => {
    const island = islandWith();
    island.trouble = "away";
    await begin(island);
    await open(island, SECRET);
    const away = door();
    island.trouble = "none";
    await open(island, SECRET);

    expect(away).toStrictEqual({ status: "locked", why: "failed" });
    expect(asked).toHaveLength(2);
    expect(door()).toStrictEqual({ lost: false, page: QUIET, status: "open" });
    expect(rounds.map((round) => round.stopped)).toStrictEqual([true, false]);
  });

  it("stays locked when the answer to a pause comes after it is locked", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    const pausing = tools().pause();
    await act(() => {
      tools().lock();
    });
    await hear(island);
    await pausing;

    expect(island.page.paused).toStrictEqual({ since: NOW });
    expect(door()).toStrictEqual(LOCKED);
    expect(asked).toHaveLength(2);
  });

  it("takes no notice of an answer that comes after it is locked", async () => {
    const island = islandWith();
    await begin(island);
    await tryIt(SECRET);
    await act(() => {
      tools().lock();
    });
    await hear(island);

    expect(asked).toHaveLength(1);
    expect(door()).toStrictEqual(LOCKED);
  });
});

describe("the secret an admin gives", () => {
  it("is written down nowhere: not in the tab, the browser or a cookie", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);

    expect(door().status).toBe("open");
    expect(sessionStorage).toHaveLength(0);
    expect(localStorage).toHaveLength(0);
    expect(document.cookie).toBe("");
  });

  it("is asked for again by a page that is loaded again", async () => {
    const island = islandWith();
    const within = await begin(island);
    await open(island, SECRET);
    await draw(null, within);
    await draw(<Watcher />);

    expect(door()).toStrictEqual(LOCKED);
    expect(asked).toHaveLength(1);
  });

  it("goes to the island's own admin addresses as a bearer token, and nowhere else", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    await change(island, "pause");
    await change(island, "resume");
    await happen(island, "A boat went past, a long way out.");
    const sent = await Promise.all(asked.map((request) => request.text()));

    expect(
      asked.map((request) => `${request.method} ${request.url}`)
    ).toStrictEqual([
      "GET http://localhost/api/admin",
      "POST http://localhost/api/admin/pause",
      "POST http://localhost/api/admin/resume",
      "POST http://localhost/api/admin/event",
    ]);
    expect(
      asked.map((request) => request.headers.get("Authorization"))
    ).toStrictEqual(asked.map(() => `Bearer ${SECRET}`));
    expect(sent).toStrictEqual([
      "",
      "",
      "",
      '{"text":"A boat went past, a long way out."}',
    ]);
  });
});

describe("what the admin page knows of the island", () => {
  it("is asked for again every ten seconds", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    island.page = { ...QUIET, now: NOW + 10_000 };
    await comeRound(island);

    expect(rounds.map((round) => round.every)).toStrictEqual([10_000]);
    expect(asked).toHaveLength(2);
    expect(shown()?.now).toBe(NOW + 10_000);
  });

  it("stays as it was last heard while the island cannot be reached, and says so", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    island.trouble = "away";
    await comeRound(island);
    const away = door();
    island.trouble = "none";
    await comeRound(island);

    expect(asked).toHaveLength(3);
    expect(away).toStrictEqual({ lost: true, page: QUIET, status: "open" });
    expect(door()).toStrictEqual({ lost: false, page: QUIET, status: "open" });
  });

  it("is no longer asked for once the page is closed", async () => {
    const island = islandWith();
    const within = await begin(island);
    await open(island, SECRET);
    await draw(null, within);

    expect(rounds.map((round) => round.stopped)).toStrictEqual([true]);
  });
});

describe("what an admin can do from the page", () => {
  it("pauses Bigfish and lets Bigfish up, showing the island as it is after each", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    await change(island, "pause");
    const paused = shown()?.paused;
    await change(island, "resume");

    expect(paused).toStrictEqual({ since: NOW });
    expect(shown()?.paused).toBeNull();
    expect(island.page.paused).toBeNull();
  });

  it("leaves the page as it was when the island does not make the change", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    island.trouble = "broken";
    await change(island, "pause");

    expect(asked).toHaveLength(2);
    expect(door()).toStrictEqual({ lost: false, page: QUIET, status: "open" });
  });

  it("changes how fast the island runs, and what a day may cost", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    const changing = tools().configure({ budget: 2, clockScale: 60 });
    await hear(island);
    await changing;

    expect(asked.at(-1)?.url).toBe("http://localhost/api/admin/settings");
    expect(await asked.at(-1)?.text()).toBe(
      JSON.stringify({ budget: 2, clockScale: 60 })
    );
    expect(shown()?.running).toStrictEqual({
      budget: 2,
      clockScale: 60,
      defaults: { budget: 10, clockScale: 1 },
    });
  });

  it("makes something happen on the island, as the island words it", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    const answer = await happen(island, "  A crate washed up at the Cove.  ");

    expect(answer).toStrictEqual({
      ok: true,
      text: "A crate washed up at the Cove.",
    });
    expect(island.happened).toStrictEqual(["A crate washed up at the Cove."]);
  });

  it("passes on why the island would not let something happen", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    const nothing = await happen(island, "\u0007");
    island.strict = true;
    const unfit = await happen(island, "Something the island will not show.");

    expect(nothing).toStrictEqual({ ok: false, why: "empty" });
    expect(unfit).toStrictEqual({ ok: false, why: "unfit" });
    expect(island.happened).toStrictEqual([]);
  });

  it("has no answer when the island is away, or answers something else", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    island.trouble = "away";
    const away = await happen(island, "A boat went past.");
    island.trouble = "broken";
    const broken = await happen(island, "A boat went past.");

    expect(away).toBeNull();
    expect(broken).toBeNull();
    expect(asked).toHaveLength(3);
  });

  it("asks the island for nothing while the door is locked", async () => {
    const island = islandWith();
    await begin(island);
    await change(island, "pause");
    await change(island, "resume");
    const answer = await happen(island, "A boat went past.");

    expect(answer).toBeNull();
    expect(asked).toHaveLength(0);
    expect(door()).toStrictEqual(LOCKED);
  });
});

describe("Bigfish's name on X, from the admin page", () => {
  it("begins a sign-in, and gives the address at X to go to", async () => {
    const island = islandWith(onX(false));
    await begin(island);
    await open(island, SECRET);
    const address = await connect(island);
    const last = asked.at(-1);

    expect(address).toBe(
      `${X_ASKS}&redirect_uri=http://localhost/api/x/callback`
    );
    expect(last?.method).toBe("POST");
    expect(last?.url).toBe("http://localhost/api/admin/x/connect");
    expect(last?.headers.get("Authorization")).toBe(`Bearer ${SECRET}`);
  });

  it("has no address to give where X is not set up, or the island is away", async () => {
    const island = islandWith();
    await begin(island);
    await open(island, SECRET);
    const off = await connect(island);
    island.trouble = "away";
    const away = await connect(island);

    expect(off).toBeNull();
    expect(away).toBeNull();
    expect(asked).toHaveLength(3);
  });

  it("signs Bigfish out, and shows the island as it then is", async () => {
    const island = islandWith(onX(true));
    await begin(island);
    await open(island, SECRET);
    const before = shown()?.x?.account;
    const leaving = tools().disconnectX();
    await hear(island);
    await leaving;

    expect(before?.handle).toBe("bigfish_world");
    expect(asked.at(-1)?.url).toBe("http://localhost/api/admin/x/disconnect");
    expect(shown()?.x?.account).toBeNull();
  });

  it("asks the island for nothing while the door is locked", async () => {
    const island = islandWith(onX(true));
    await begin(island);
    const address = await connect(island);
    await tools().disconnectX();

    expect(address).toBeNull();
    expect(asked).toHaveLength(0);
    expect(island.page.x?.account).not.toBeNull();
  });
});

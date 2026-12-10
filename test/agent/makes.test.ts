import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import type {
  CreatureAgent,
  GiftChecks,
} from "../../src/server/creature-agent.ts";
import type { Checked, Maker } from "../../src/server/jobs/maker.ts";
import type { Mind } from "../../src/server/mind/mind.ts";
import { trustWords } from "../../src/server/mind/moderation.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import type { Action } from "../../src/world/actions.ts";
import { MINUTE, nextDayAt } from "../../src/world/clock.ts";
import type { GalleryPage } from "../../src/world/pages.ts";
import { CREATURE_NAME } from "../../src/world/viewer.ts";
import { tinyJpeg } from "../server/fixtures/tiny-jpeg.ts";
import { tinyPng } from "../server/fixtures/tiny-png.ts";

const ORIGIN = "http://pikku.test";

/** Longer than the walk from the Hollow to the Shed. */
const WALK_MS = 5 * MINUTE;

/** Longer than a thing takes to make, in Bigfish's time. */
const MAKING_MS = 31 * MINUTE;

/** A real moment, and how long after one look the next may be. */
const REAL = 1_800_000_000_000;
const LATER = 6000;

const TRUSTING: GiftChecks = { picture: trustWords, words: trustWords };

const SPEND = {
  dollars: 0.032,
  model: "maker-model",
  usage: { cached: 0, input: 50_000, output: 2000, reasoning: 0 },
};

const GOING: Checked = { state: "going" };

const over = (change: Partial<Extract<Checked, { state: "over" }>> = {}) =>
  ({
    made: { shows: "A kite of green leaves on a string.", title: "Leaf Kite" },
    picture: tinyPng(),
    spend: SPEND,
    state: "over",
    why: null,
    ...change,
  }) satisfies Checked;

interface Asked {
  begun: string[];
  checked: string[];
  stopped: string[];
}

/** A maker that says what it is told to, one look at a time. */
const pretendMaker = (checks: Checked[], asked: Asked): Maker => ({
  begin: (what) => {
    asked.begun.push(what);

    return Promise.resolve(`sess_${asked.begun.length}`);
  },
  check: (session) => {
    asked.checked.push(session);

    return Promise.resolve(checks.shift() ?? GOING);
  },
  stop: (session) => {
    asked.stopped.push(session);

    return Promise.resolve(SPEND);
  },
});

/** What a mind that wants to make a kite does next. */
const towardsKite = (observation: Observation): Action => {
  if (observation.place !== "shed") {
    return { place: "shed", type: "go_to" };
  }

  return observation.workbench?.readyInSeconds === 0
    ? { type: "make", what: "a kite out of leaves" }
    : { minutes: 1, type: "wait" };
};

/** A mind that goes to the Shed and makes a kite as soon as it may. */
const kiteMaker = (seen: Observation[]): Mind => ({
  moderate: trustWords,
  takeTurn: async (observation, act) => {
    seen.push(observation);
    await act({
      action: towardsKite(observation),
      id: `kite-${observation.heartbeat}`,
    });

    return { thought: "A kite, I think." };
  },
});

/**
 * Starts a world, walks Bigfish to the Shed the next morning and sets Bigfish to
 * work. It answers with the world time at which the making began.
 */
const setToWork = async (
  agent: CreatureAgent,
  seen: Observation[],
  maker: Maker | null
): Promise<number> => {
  await agent.onStart();
  agent.useMind(kiteMaker(seen));
  agent.useGiftChecks(TRUSTING);

  if (maker !== null) {
    agent.useMaker(maker);
  }

  const morning = nextDayAt(Date.now());
  await agent.beatAt(morning);
  await agent.beatAt(morning + WALK_MS);

  return morning + WALK_MS;
};

/**
 * Every world in this file keeps its pictures in the one bucket, and each
 * numbers what it makes from one, so a test that looks for a picture clears
 * away any that an earlier world left.
 */
const clearPictures = async (): Promise<void> => {
  await env.PICTURES.delete(["made/1.png", "made/2.png"]);
};

/** Looks in on the make at a real time, and waits for the look to be over. */
const tend = async (agent: CreatureAgent, realAt: number): Promise<boolean> => {
  const tended = agent.tendMake(realAt);
  await agent.whenMade();

  return tended;
};

const newAsked = (): Asked => ({ begun: [], checked: [], stopped: [] });

/** A maker that cannot get a session started. */
const stalling = (asked: Asked): Maker => ({
  ...pretendMaker([], asked),
  begin: () => Promise.reject(new Error("No computer could be had.")),
});

/** A maker whose first look in fails, and whose next finds the thing made. */
const flaky = (asked: Asked): Maker => {
  const steady = pretendMaker([over()], asked);
  const looks = { failed: false };

  return {
    ...steady,
    check: (session) => {
      if (looks.failed) {
        return steady.check(session);
      }

      looks.failed = true;

      return Promise.reject(new Error("No route."));
    },
  };
};

const NOT_MADE =
  "Bigfish tried to make a kite out of leaves at the workbench in 棚屋, but it would not come together.";

describe("something Bigfish makes", () => {
  it("is started, looked in on until it is over, and told as news", async () => {
    const seen: Observation[] = [];
    const asked = newAsked();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName(CREATURE_NAME),
      async (agent: CreatureAgent, state) => {
        const at = await setToWork(
          agent,
          seen,
          pretendMaker([GOING, over()], asked)
        );

        const tended = [
          await tend(agent, REAL),
          // Too soon after the last look to look again.
          await tend(agent, REAL + 1000),
          await tend(agent, REAL + LATER),
          await tend(agent, REAL + 2 * LATER),
        ];

        const hidden = agent.madePicture(1);
        // Bigfish is still at the workbench, so nothing is said of it yet.
        const early = agent.tellMakes(at + 10 * MINUTE);
        const stored = await env.PICTURES.head("made/1.png");
        const told = agent.tellMakes(at + MAKING_MS);
        await agent.beatAt(at + MAKING_MS + MINUTE);

        return {
          again: agent.tellMakes(at + MAKING_MS + 2 * MINUTE),
          doing: seen.at(-2)?.activity,
          early,
          hidden,
          makes: state.storage.sql
            .exec(
              "SELECT what, status, session, title, picture, width, dollars, ms FROM makes"
            )
            .toArray(),
          news: seen.at(-1)?.news.map((event) => event.text),
          shown: agent.madePicture(1),
          stored: stored?.httpMetadata,
          tended,
          told,
        };
      }
    );

    expect(asked).toStrictEqual({
      begun: ["a kite out of leaves"],
      checked: ["sess_1", "sess_1"],
      stopped: [],
    });
    expect(result).toMatchObject({
      again: false,
      early: false,
      hidden: null,
      shown: "made/1.png",
      stored: { contentType: "image/png" },
      tended: [true, false, true, true],
      told: true,
    });
    expect(result.makes).toStrictEqual([
      {
        dollars: 0.032,
        ms: 2 * LATER,
        picture: "made/1.png",
        session: "sess_1",
        status: "done",
        title: "Leaf Kite",
        what: "a kite out of leaves",
        width: 16,
      },
    ]);
    expect(result.news).toContain(
      "Bigfish made “Leaf Kite” at the workbench in 棚屋. A kite of green leaves on a string."
    );
  });

  it("is in the gallery, with its picture, and Bigfish is reminded of it", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName(CREATURE_NAME),
      async (agent: CreatureAgent) => {
        agent.useMind(kiteMaker(seen));
        const loop = agent.state?.creature.at ?? 0;
        await agent.beatAt(loop + 10 * MINUTE);

        return {
          made: seen.at(-1)?.made,
          madeToday: seen.at(-1)?.madeToday,
          page: agent.readGallery(),
        };
      }
    );

    const page = await exports.default.fetch(`${ORIGIN}/api/gallery`);
    const picture = await exports.default.fetch(`${ORIGIN}/api/gallery/1.png`);
    const missing = await exports.default.fetch(`${ORIGIN}/api/gallery/2.png`);

    expect([result.made, result.madeToday]).toStrictEqual([
      ["Leaf Kite"],
      "Leaf Kite",
    ]);
    await expect(page.json<GalleryPage>()).resolves.toMatchObject({
      things: [
        {
          height: 12,
          id: 1,
          shows: "A kite of green leaves on a string.",
          title: "Leaf Kite",
          what: "a kite out of leaves",
          width: 16,
        },
      ],
      total: 1,
    });
    expect(picture.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await picture.arrayBuffer()).length).toBeLessThan(
      tinyPng().length
    );
    expect(missing.status).toBe(404);
  });

  it("is still collected if the server stops and starts in the middle", async () => {
    const seen: Observation[] = [];
    const asked = newAsked();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("steady"),
      async (agent: CreatureAgent, state) => {
        const maker = pretendMaker([GOING, over()], asked);
        await setToWork(agent, seen, maker);
        await tend(agent, REAL);
        await tend(agent, REAL + LATER);
        await agent.onStart();
        await tend(agent, REAL + 2 * LATER);

        return state.storage.sql
          .exec("SELECT status, session, title FROM makes")
          .toArray();
      }
    );

    expect(asked.begun).toHaveLength(1);
    expect(asked.checked).toStrictEqual(["sess_1", "sess_1"]);
    expect(result).toStrictEqual([
      { session: "sess_1", status: "done", title: "Leaf Kite" },
    ]);
  });
});

describe("something that does not come together", () => {
  it("is told to Bigfish as that, and still counted in what was spent", async () => {
    const seen: Observation[] = [];
    const asked = newAsked();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("fumbling"),
      async (agent: CreatureAgent, state) => {
        await clearPictures();

        const nothing = over({
          made: null,
          picture: null,
          why: "Nothing was made.",
        });

        const at = await setToWork(agent, seen, pretendMaker([nothing], asked));
        await tend(agent, REAL);
        await tend(agent, REAL + LATER);
        agent.tellMakes(at + MAKING_MS);
        await agent.beatAt(at + MAKING_MS + MINUTE);

        return {
          gallery: agent.readGallery(),
          makes: state.storage.sql
            .exec("SELECT status, error, title, picture, dollars FROM makes")
            .toArray(),
          madeToday: seen.at(-1)?.madeToday,
          news: seen.at(-1)?.news.map((event) => event.text),
          stored: await env.PICTURES.head("made/1.png"),
        };
      }
    );

    expect(result.makes).toStrictEqual([
      {
        dollars: 0.032,
        error: "Nothing was made.",
        picture: null,
        status: "failed",
        title: null,
      },
    ]);
    expect([result.news?.includes(NOT_MADE), result.madeToday]).toStrictEqual([
      true,
      null,
    ]);
    expect(result.gallery).toStrictEqual({ things: [], total: 0 });
    expect(result.stored).toBeNull();
  });

  it("is told to Bigfish as that when it could not even be started", async () => {
    const seen: Observation[] = [];
    const asked = newAsked();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("stalled"),
      async (agent: CreatureAgent, state) => {
        const at = await setToWork(agent, seen, stalling(asked));
        const tended = await tend(agent, REAL);
        // There is no session to look in on, so there is nothing more to do.
        const again = await tend(agent, REAL + LATER);
        agent.tellMakes(at + MAKING_MS);
        await agent.beatAt(at + MAKING_MS + MINUTE);

        return {
          again,
          makes: state.storage.sql
            .exec("SELECT status, session, error, dollars FROM makes")
            .toArray(),
          news: seen.at(-1)?.news.map((event) => event.text),
          tended,
        };
      }
    );

    expect(result).toMatchObject({ again: false, tended: true });
    expect(asked.checked).toStrictEqual([]);
    expect(result.makes).toStrictEqual([
      {
        dollars: 0,
        error: "No computer could be had.",
        session: null,
        status: "failed",
      },
    ]);
    expect(result.news).toContain(NOT_MADE);
  });

  it("is looked in on again after a look that failed", async () => {
    const asked = newAsked();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("patient"),
      async (agent: CreatureAgent, state) => {
        await clearPictures();
        await setToWork(agent, [], flaky(asked));
        await tend(agent, REAL);
        await tend(agent, REAL + LATER);

        const during = state.storage.sql
          .exec("SELECT status, error FROM makes")
          .toArray();

        await tend(agent, REAL + 2 * LATER);

        return {
          after: state.storage.sql
            .exec("SELECT status, error, title FROM makes")
            .toArray(),
          during,
        };
      }
    );

    expect(result.during).toStrictEqual([{ error: null, status: "making" }]);
    expect(asked.checked).toStrictEqual(["sess_1"]);
    expect(result.after).toStrictEqual([
      { error: null, status: "done", title: "Leaf Kite" },
    ]);
  });

  it("is not kept if its picture cannot be stored, and is still paid for", async () => {
    const put = vi
      .spyOn(env.PICTURES, "put")
      .mockRejectedValueOnce(new Error("The bucket is full."));

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("unstored"),
      async (agent: CreatureAgent, state) => {
        await clearPictures();
        await setToWork(agent, [], pretendMaker([over()], newAsked()));
        await tend(agent, REAL);
        await tend(agent, REAL + LATER);

        return {
          gallery: agent.readGallery(),
          makes: state.storage.sql
            .exec("SELECT status, error, title, picture, dollars FROM makes")
            .toArray(),
        };
      }
    );

    put.mockRestore();

    expect(result.makes).toStrictEqual([
      {
        dollars: 0.032,
        error: "The bucket is full.",
        picture: null,
        status: "failed",
        title: null,
      },
    ]);
    expect(result.gallery).toStrictEqual({ things: [], total: 0 });
  });

  it("is given up on when it has taken too long", async () => {
    const seen: Observation[] = [];
    const asked = newAsked();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("slow"),
      async (agent: CreatureAgent, state) => {
        await setToWork(agent, seen, pretendMaker([], asked));
        await tend(agent, REAL);
        await tend(agent, REAL + LATER);
        await tend(agent, REAL + 6 * 60_000);

        return state.storage.sql
          .exec("SELECT status, error, dollars FROM makes")
          .toArray();
      }
    );

    expect(asked.stopped).toStrictEqual(["sess_1"]);
    expect(asked.checked).toStrictEqual(["sess_1"]);
    expect(result).toStrictEqual([
      { dollars: 0.032, error: "It took too long.", status: "failed" },
    ]);
  });

  it("keeps no picture that is not a plain drawing, or fails its check", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("careful"),
      async (agent: CreatureAgent, state) => {
        await clearPictures();
        const asked = newAsked();
        const photo = over({ picture: tinyJpeg() });
        await setToWork(agent, [], pretendMaker([photo, over()], asked));
        await tend(agent, REAL);
        await tend(agent, REAL + LATER);
        // A second thing, whose picture the check turns down.
        agent.useGiftChecks({
          picture: () => Promise.resolve(false),
          words: trustWords,
        });
        state.storage.sql.exec(
          `INSERT INTO makes (call_id, day, at, real_at, what, status)
           VALUES ('second', 1, 0, 0, 'a boat', 'pending')`
        );
        await tend(agent, REAL + 2 * LATER);
        await tend(agent, REAL + 3 * LATER);

        return {
          makes: state.storage.sql
            .exec("SELECT status, error FROM makes ORDER BY id")
            .toArray(),
          stored: [
            await env.PICTURES.head("made/1.png"),
            await env.PICTURES.head("made/2.png"),
          ],
        };
      }
    );

    expect(result.makes).toStrictEqual([
      { error: "It is not a PNG.", status: "failed" },
      { error: "Its picture was not fit to show.", status: "failed" },
    ]);
    expect(result.stored).toStrictEqual([null, null]);
  });

  it("comes to nothing at once when there is nothing to make it with", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("empty-handed"),
      async (agent: CreatureAgent, state) => {
        await setToWork(agent, seen, null);
        const tended = await tend(agent, REAL);

        return {
          makes: state.storage.sql
            .exec("SELECT status, error, dollars FROM makes")
            .toArray(),
          tended,
        };
      }
    );

    expect(result).toStrictEqual({
      makes: [
        {
          dollars: 0,
          error: "There was nothing to make it with.",
          status: "failed",
        },
      ],
      tended: false,
    });
  });
});

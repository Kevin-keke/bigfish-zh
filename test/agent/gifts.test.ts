import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import { REAL_DAY_MS, spendingDayStart } from "../../src/server/budget.ts";
import type {
  CreatureAgent,
  GiftChecks,
  Offer,
} from "../../src/server/creature-agent.ts";
import { loadSeal } from "../../src/server/db/store.ts";
import type { Judge, Judged, Offering } from "../../src/server/jobs/gifts.ts";
import type { Mind } from "../../src/server/mind/mind.ts";
import { TurnError } from "../../src/server/mind/mind.ts";
import type { Moderate } from "../../src/server/mind/moderation.ts";
import { trustWords } from "../../src/server/mind/moderation.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import { VISITOR_COOKIE, markOf } from "../../src/server/visitors.ts";
import type { AdminGifts, GiftRemoval } from "../../src/world/admin.ts";
import { MINUTE, nextDayAt } from "../../src/world/clock.ts";
import {
  GIFTS_PER_ADDRESS,
  GIFTS_PER_VISITOR,
  TRIES_PER_ADDRESS,
  TRIES_PER_VISITOR,
  GIFTS_WAITING,
  LETTERBOX_PLACE,
} from "../../src/world/gifts.ts";
import type { PlaceId } from "../../src/world/map.ts";
import type { GiftAnswer } from "../../src/world/pages.ts";
import { CREATURE_NAME } from "../../src/world/viewer.ts";
import { tinyJpeg } from "../server/fixtures/tiny-jpeg.ts";

const ORIGIN = "http://pikku.test";

/** The secret the tests' configuration sets. */
const SECRET = "a-secret-only-the-tests-know";

/** Longer than the walk from anywhere to anywhere. */
const WALK_MS = 5 * MINUTE;

const TRUSTING: GiftChecks = { picture: trustWords, words: trustWords };

const SPEND = {
  dollars: 0.001,
  model: "judge-model",
  usage: { cached: 0, input: 7000, output: 30, reasoning: 0 },
};

/** A judge that makes the same thing of every gift, and keeps what it saw. */
const judging =
  (judged: Judged, shown: Offering[] = []): Judge =>
  (offering) => {
    shown.push(offering);

    return Promise.resolve({ judged, spend: SPEND });
  };

const KEEPS: Judged = { caption: null, outcome: "kept" };

type Looked = Awaited<ReturnType<Judge>>;

/** What ends a look that is being held open. */
interface Held {
  end: (looked: Looked) => void;
}

/** A look at a gift that goes on until the test ends it. */
const heldLook = () => {
  const held: Held = {
    end: () => {
      throw new Error("The look has not begun.");
    },
  };

  // oxlint-disable-next-line promise/avoid-new -- the test ends it by hand.
  const promise = new Promise<Looked>((resolve) => {
    held.end = resolve;
  });

  return { end: (looked: Looked) => held.end(looked), promise };
};

/**
 * A check that gives everything the same answer, but not until this many
 * wait on it.
 */
const answeringTogether = (count: number, fit: boolean): Moderate => {
  const waiting: ((fit: boolean) => void)[] = [];

  return () =>
    // oxlint-disable-next-line promise/avoid-new -- held until the others come.
    new Promise<boolean>((resolve) => {
      waiting.push(resolve);

      if (waiting.length >= count) {
        for (const answer of waiting) {
          answer(fit);
        }
      }
    });
};

/** A check that passes everything, but not until this many wait on it. */
const passingTogether = (count: number): Moderate =>
  answeringTogether(count, true);

/** How many pictures of gifts the bucket holds. */
const picturesStored = async (): Promise<number> => {
  const listed = await env.PICTURES.list({ prefix: "gifts/" });

  return listed.objects.length;
};

/** What became of each gift, and whether its picture is still known of. */
const rowsOf = (sql: SqlStorage) =>
  sql
    .exec(
      `SELECT kind, status, outcome, picture IS NOT NULL AS stored
       FROM gifts ORDER BY left_at`
    )
    .toArray();

/** Whether a line has the words of the note these tests remove in it. */
const isUnkind = (line: string): boolean => line.includes("unkind");

/** Where a seeker is pointed. A test moves it by changing the place. */
interface Target {
  place: PlaceId;
}

/** A mind that walks to wherever it is pointed, and stays there. */
const seeker = (seen: Observation[], target: Target): Mind => ({
  moderate: trustWords,
  takeTurn: async (observation, act) => {
    seen.push(observation);
    await act({
      action:
        observation.place === target.place
          ? { minutes: 1, type: "wait" }
          : { place: target.place, type: "go_to" },
      id: `seeker-${observation.heartbeat}`,
    });

    return { thought: "Off I go." };
  },
});

const aNote = (note: string, cookie: string | null = null): Offer => ({
  cookie,
  from: null,
  kind: "note",
  name: " Sam ",
  note,
  picture: null,
});

const aPicture = (): Offer => ({
  cookie: null,
  from: null,
  kind: "picture",
  name: "Sam",
  note: null,
  picture: tinyJpeg(),
});

/** Where a gift that was taken landed. */
const placeOf = (answer: GiftAnswer): PlaceId => {
  if (!answer.ok || answer.gift.place === null) {
    throw new Error("The gift was not taken.");
  }

  return answer.gift.place;
};

const whyOf = (answer: GiftAnswer): string => (answer.ok ? "ok" : answer.why);

/** Asks as an admin does, with the secret. A body makes it a POST. */
const asAdmin = (path: string, body?: string): Promise<Response> =>
  exports.default.fetch(
    new Request(`${ORIGIN}${path}`, {
      body,
      headers: { Authorization: `Bearer ${SECRET}` },
      method: body === undefined ? "GET" : "POST",
    })
  );

/** The cookie a browser would send back after being given this value. */
const cookieOf = (sealed: string | null): string =>
  `${VISITOR_COOKIE}=${sealed ?? ""}`;

/**
 * Walks Bigfish to where it is pointed, lets it take out what is in the
 * letterbox if that is where it is, has the first of it looked at and told,
 * and gives the mind one more turn to hear of it.
 */
const visit = async (agent: CreatureAgent, morning: number) => {
  await agent.beatAt(morning);
  const there = morning + WALK_MS;
  await agent.beatAt(there);
  const started = agent.startJudging(there);
  await agent.whenJudged();
  const told = agent.tellGifts(there + 10_000);
  await agent.beatAt(there + 2 * MINUTE);

  return { started, there, told };
};

describe("a note left for Bigfish", () => {
  it("waits in the letterbox until Bigfish is home and awake, then is told as news", async () => {
    const seen: Observation[] = [];
    const shown: Offering[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("gifted"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        // Bigfish is off at the Cove when the note is left.
        const target: Target = { place: "cove" };
        agent.useMind(seeker(seen, target));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS, shown));
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        const away = morning + WALK_MS;
        await agent.beatAt(away);
        const left = await agent.leaveGift(aNote("Hello from\nthe mainland!"));
        const waiting = agent.state?.gifts;
        const early = agent.startJudging(away + MINUTE);
        target.place = placeOf(left.answer);
        const visited = await visit(agent, away + 2 * MINUTE);

        return {
          again: agent.tellGifts(visited.there + 11_000),
          early,
          gifts: state.storage.sql
            .exec(
              "SELECT name, note, status, outcome, attempts, dollars FROM gifts"
            )
            .toArray(),
          kept: agent.state?.gifts,
          news: seen.at(-1)?.news.map((event) => event.text),
          place: target.place,
          visited,
          waiting,
        };
      }
    );

    expect(result).toMatchObject({
      again: false,
      early: false,
      visited: { started: true, told: true },
    });
    expect(result.place).toBe(LETTERBOX_PLACE);
    expect(shown).toStrictEqual([
      {
        from: "Sam",
        kind: "note",
        note: "Hello from the mainland!",
        picture: null,
      },
    ]);
    expect(result.news).toContain(
      "Bigfish found a note from Sam in the letterbox and kept it. It says: “Hello from the mainland!”"
    );
    expect([result.waiting, result.kept, result.gifts]).toMatchObject([
      [{ kind: "note", place: result.place, state: "waiting" }],
      [{ kind: "note", place: result.place, state: "kept" }],
      [
        {
          attempts: 1,
          dollars: 0.001,
          name: "Sam",
          note: "Hello from the mainland!",
          outcome: "kept",
          status: "judged",
        },
      ],
    ]);
  });

  it("is shown to its own visitor, and to everyone once Bigfish has kept it", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("gifted"),
      async (agent: CreatureAgent) => {
        const second = await agent.leaveGift(aNote("And another thing."));

        return {
          mine: await agent.readOwnGifts(cookieOf(second.sealed), null),
          page: agent.readGifts(),
          stranger: await agent.readOwnGifts(null, null),
        };
      }
    );

    expect(result.page).toMatchObject({
      kept: [{ caption: null, from: "Sam", note: "Hello from the mainland!" }],
      open: true,
      waiting: 1,
    });
    expect(result.mine).toMatchObject({
      gifts: [{ fate: null, kind: "note" }],
      left: GIFTS_PER_VISITOR - 1,
    });
    expect(result.stranger).toStrictEqual({
      gifts: [],
      left: GIFTS_PER_VISITOR,
    });
  });
});

describe("a second gift under the same name", () => {
  it("is told to Bigfish as one more from that name, and to nobody else", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("regular"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(seeker(seen, { place: LETTERBOX_PLACE }));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        const heard: (string | undefined)[][] = [];

        // Two visitors, since each may leave one thing a day, with one name.
        for (const [index, note] of ["One.", "Two."].entries()) {
          const began = morning + (1 + index * 3) * MINUTE;
          // oxlint-disable-next-line no-await-in-loop -- one after another.
          await agent.leaveGift(aNote(note));
          agent.startJudging(began);
          // oxlint-disable-next-line no-await-in-loop -- one after another.
          await agent.whenJudged();
          agent.tellGifts(began + MINUTE);
          // oxlint-disable-next-line no-await-in-loop -- one after another.
          await agent.beatAt(began + 2 * MINUTE);
          heard.push(
            (seen.at(-1)?.news ?? [])
              .filter((event) => event.kind === "gift")
              .map((event) => event.aside)
          );
        }

        return {
          diary: state.storage.sql
            .exec<{ text: string }>(
              "SELECT text FROM events WHERE kind = 'gift' ORDER BY id"
            )
            .toArray()
            .map((row) => row.text),
          heard,
          shown: (agent.state?.events ?? []).map((event) => event.aside),
        };
      }
    );

    expect(result.heard).toStrictEqual([
      [undefined],
      [
        "Sam has left Bigfish one thing before this: a note Bigfish kept, earlier today.",
      ],
    ]);
    // The diary and the viewers have the plain line, and nothing of before.
    expect(result.diary).toStrictEqual([
      "Bigfish found a note from Sam in the letterbox and kept it. It says: “One.”",
      "Bigfish found a note from Sam in the letterbox and kept it. It says: “Two.”",
    ]);
    expect(result.shown.every((aside) => aside === undefined)).toBeTruthy();
  });
});

describe("a letterbox with several things in it", () => {
  it("is emptied in one go, and what was in it looked at one thing at a time", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("popular"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const target: Target = { place: LETTERBOX_PLACE };
        agent.useMind(seeker([], target));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));

        for (const note of ["One.", "Two.", "Three."]) {
          // oxlint-disable-next-line no-await-in-loop -- one after another.
          await agent.leaveGift(aNote(note));
        }

        const before = agent.readGifts()?.waiting;
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        const looks = [agent.startJudging(morning + 1000)];
        const emptied = agent.readGifts()?.waiting;
        const onMap = agent.state?.gifts;
        await agent.whenJudged();
        // The next is not looked at before the first is told, nor before
        // Bigfish has heard of it.
        looks.push(agent.startJudging(morning + 2000));
        agent.tellGifts(morning + 3000);
        looks.push(agent.startJudging(morning + 4000));
        // Bigfish hears, and sets off for the Cove with the rest still in hand.
        target.place = "cove";
        const setOff = morning + 2 * MINUTE;
        await agent.beatAt(setOff);
        looks.push(agent.startJudging(setOff + 1000));
        await agent.whenJudged();
        agent.tellGifts(setOff + 2000);
        // A walk is not cut short for it, so the third waits for the Cove.
        await agent.beatAt(setOff + 3000);
        looks.push(agent.startJudging(setOff + 4000));
        const walking = agent.state?.creature.activity.kind;
        await agent.beatAt(setOff + WALK_MS);
        looks.push(agent.startJudging(setOff + WALK_MS + 1000));
        await agent.whenJudged();

        return {
          before,
          emptied,
          looks,
          onMap,
          rows: state.storage.sql
            .exec("SELECT status, outcome FROM gifts ORDER BY left_at")
            .toArray(),
          walking,
        };
      }
    );

    expect(result).toMatchObject({ before: 3, emptied: 0, onMap: [] });
    expect(result.walking).toBe("walking");
    expect(result.looks).toStrictEqual([true, false, false, true, false, true]);
    expect(result.rows).toStrictEqual(
      Array.from({ length: 3 }, () => ({ outcome: "kept", status: "judged" }))
    );
  });

  it("has the mind's turn wait for the look, so that Bigfish hears at once", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("prompt"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useMind(seeker(seen, { place: LETTERBOX_PLACE }));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        await agent.leaveGift(aNote("Hello."));
        // Bigfish's minute of sitting is up, so a turn is due.
        const due = morning + MINUTE;
        const looking = agent.startJudging(due);
        const held = agent.startBeat(due);
        await agent.whenJudged();
        agent.tellGifts(due + 1000);
        const begun = agent.startBeat(due + 2000);
        await agent.whenIdle();

        return {
          begun,
          heard: seen.at(-1)?.news.map((event) => event.text),
          held,
          looking,
          turns: seen.length,
        };
      }
    );

    expect(result).toMatchObject({ begun: true, held: false, looking: true });
    expect(result.turns).toBe(2);
    expect(result.heard).toStrictEqual([
      "Bigfish found a note from Sam in the letterbox and kept it. It says: “Hello.”",
    ]);
  });

  it("cuts a sit short for the news of it", async () => {
    const seen: Observation[] = [];

    // A mind that sits for ten minutes at a time, whatever it is told.
    const sitter: Mind = {
      moderate: trustWords,
      takeTurn: async (observation, act) => {
        seen.push(observation);
        await act({
          action: { minutes: 10, type: "wait" },
          id: `sitter-${observation.heartbeat}`,
        });

        return { thought: null };
      },
    };

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("sitting"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useMind(sitter);
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        await agent.leaveGift(aNote("Hello."));
        agent.startJudging(morning + MINUTE);
        await agent.whenJudged();
        // Nine minutes of the sit are still to go.
        const early = agent.startBeat(morning + MINUTE + 1000);
        agent.tellGifts(morning + MINUTE + 2000);
        const roused = agent.startBeat(morning + MINUTE + 3000);
        await agent.whenIdle();

        return {
          early,
          heard: seen.at(-1)?.news.map((event) => event.kind),
          roused,
          turns: seen.length,
        };
      }
    );

    expect(result).toStrictEqual({
      early: false,
      heard: ["gift"],
      roused: true,
      turns: 2,
    });
  });

  it("is left as it is while Bigfish is asleep beside it", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("sound-asleep"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(seeker([], { place: LETTERBOX_PLACE }));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        await agent.leaveGift(aNote("Sleep well."));
        state.storage.sql.exec(
          `UPDATE world
           SET state = json_set(state, '$.creature.activity.kind', 'sleeping')`
        );

        return {
          asleep: agent.startJudging(nextDayAt(Date.now())),
          waiting: agent.readGifts()?.waiting,
        };
      }
    );

    expect(result).toStrictEqual({ asleep: false, waiting: 1 });
  });

  it("is left as it is while Bigfish is paused, and emptied once Bigfish is let up", async () => {
    const shown: Offering[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("held-post"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useMind(seeker([], { place: LETTERBOX_PLACE }));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS, shown));
        await agent.leaveGift(aNote("Later, then."));
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        agent.pause();
        // Looking costs money, and a paused Bigfish spends none.
        const paused = agent.startJudging(morning + 1000);
        const held = agent.readGifts()?.waiting;
        const looked = shown.length;
        await agent.resume();
        const resumed = agent.startJudging(morning + 2000);
        await agent.whenJudged();

        return { held, looked, paused, resumed, waiting: agent.readGifts() };
      }
    );

    expect(result).toMatchObject({
      held: 1,
      looked: 0,
      paused: false,
      resumed: true,
      waiting: { waiting: 0 },
    });
    expect(shown).toHaveLength(1);
  });
});

describe("what a visitor may leave", () => {
  it("is only so many things in a day, however they are judged", async () => {
    const answers = await runInDurableObject(
      env.CreatureAgent.getByName("generous"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const first = await agent.leaveGift(aNote("One."));
        const cookie = cookieOf(first.sealed);
        const more: GiftAnswer[] = [];

        for (let left = 1; left <= GIFTS_PER_VISITOR; left += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one after another, as a visitor would.
          const next = await agent.leaveGift(aNote(`Number ${left}.`, cookie));
          more.push(next.answer);
        }

        const other = await agent.leaveGift(aNote("From someone else."));

        const forged = await agent.leaveGift(
          aNote("Me again.", `${VISITOR_COOKIE}=someone.else`)
        );

        return {
          forged: forged.sealed !== null,
          more: more.map((answer) => whyOf(answer)),
          other: whyOf(other.answer),
        };
      }
    );

    expect(answers.more).toStrictEqual([
      ...Array.from({ length: GIFTS_PER_VISITOR - 1 }, () => "ok"),
      "limit",
    ]);
    expect(answers.other).toBe("ok");
    expect(answers.forged).toBeTruthy();
  });

  it("is nothing once the letterbox is full", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("crowded"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const answers: GiftAnswer[] = [];

        for (let left = 0; left <= GIFTS_WAITING; left += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one after another.
          const next = await agent.leaveGift(aNote(`Note ${left}.`));
          answers.push(next.answer);
        }

        return {
          places: new Set(agent.state?.gifts?.map((gift) => gift.place)),
          waiting: agent.readGifts()?.waiting,
          whys: answers.map((answer) => whyOf(answer)),
        };
      }
    );

    expect(result.whys.slice(0, GIFTS_WAITING)).toStrictEqual(
      Array.from({ length: GIFTS_WAITING }, () => "ok")
    );
    expect(result.whys.at(-1)).toBe("full");
    // Every one of them went into the letterbox, and is still in it.
    expect(result.places).toStrictEqual(new Set([LETTERBOX_PLACE]));
    expect(result.waiting).toBe(GIFTS_WAITING);
  });

  it("is nothing more if the day's gift went in while this one was checked", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("twice-over"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useJudge(judging(KEEPS));
        // Two things are checked at once, and neither is through first.
        agent.useGiftChecks({ picture: trustWords, words: passingTogether(2) });
        // Nothing is left by this, but the visitor has a cookie after it.
        const known = await agent.leaveGift(aNote(" "));
        const cookie = cookieOf(known.sealed);
        const before = await picturesStored();

        const both = await Promise.all([
          agent.leaveGift({ ...aPicture(), cookie }),
          agent.leaveGift({ ...aPicture(), cookie }),
        ]);

        return {
          rows: state.storage.sql
            .exec(
              "SELECT kind, status, picture IS NOT NULL AS stored FROM gifts"
            )
            .toArray(),
          stored: (await picturesStored()) - before,
          whys: both.map((left) => whyOf(left.answer)).toSorted(),
        };
      }
    );

    expect(result.whys).toStrictEqual(["limit", "ok"]);
    // The one that was turned away left no picture behind it.
    expect(result.stored).toBe(1);
    expect(result.rows).toStrictEqual([
      { kind: "picture", status: "waiting", stored: 1 },
    ]);
  });

  it("is not something that fails the check, of which nothing is kept", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("guarded"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const checked: string[] = [];
        agent.useGiftChecks({
          picture: trustWords,
          words: (text) => {
            checked.push(text);

            return Promise.resolve(false);
          },
        });
        agent.useJudge(judging(KEEPS));
        const left = await agent.leaveGift(aNote("Something horrid."));

        return {
          checked,
          mine: await agent.readOwnGifts(cookieOf(left.sealed), null),
          onMap: agent.state?.gifts,
          rows: state.storage.sql
            .exec("SELECT name, note, place, status, outcome FROM gifts")
            .toArray(),
          why: whyOf(left.answer),
        };
      }
    );

    expect(result.why).toBe("unfit");
    expect(result.checked).toStrictEqual(["Sam\nSomething horrid."]);
    expect(result.onMap).toStrictEqual([]);
    expect(result.rows).toStrictEqual([
      { name: "", note: null, outcome: "unfit", place: null, status: "judged" },
    ]);
    // Nothing was left, so the day's gift is still to leave.
    expect(result.mine).toMatchObject({
      gifts: [{ fate: "unfit", place: null }],
      left: GIFTS_PER_VISITOR,
    });
  });

  it("is still to leave after a try that failed the check, a few times over", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("second-thoughts"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useJudge(judging(KEEPS));
        // A check that minds one word, and nothing else.
        agent.useGiftChecks({
          picture: trustWords,
          words: (text) => Promise.resolve(!text.includes("horrid")),
        });
        const first = await agent.leaveGift(aNote("Something horrid."));
        const cookie = cookieOf(first.sealed);
        const better = await agent.leaveGift(aNote("Something kind.", cookie));
        const after = await agent.readOwnGifts(cookie, null);
        const again = await agent.leaveGift(aNote("And another.", cookie));

        // Somebody else, who only ever tries what fails the check.
        const rude = await agent.leaveGift(aNote("A horrid thing."));
        const theirs = cookieOf(rude.sealed);
        const tries: string[] = [whyOf(rude.answer)];

        for (let tried = 1; tried <= TRIES_PER_VISITOR; tried += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one after another, as a visitor would.
          const next = await agent.leaveGift(aNote("Still horrid.", theirs));
          tries.push(whyOf(next.answer));
        }

        const spent = await agent.readOwnGifts(theirs, null);

        return {
          after: after.left,
          again: whyOf(again.answer),
          better: whyOf(better.answer),
          first: whyOf(first.answer),
          spent: spent.left,
          tries,
        };
      }
    );

    expect([result.first, result.better]).toStrictEqual(["unfit", "ok"]);
    // The one that was let in is the day's gift.
    expect([result.after, result.again]).toStrictEqual([0, "limit"]);
    // There are only so many tries in a day, and then there is nothing left.
    expect(result.tries).toStrictEqual([
      ...Array.from({ length: TRIES_PER_VISITOR }, () => "unfit"),
      "limit",
    ]);
    expect(result.spent).toBe(0);
  });

  it("is nothing at all when there is nothing to check it with", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("shut"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        // No checks and no judge are set: the tests have no key for either.
        const empty = await agent.leaveGift(aNote("Hello?"));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const blank = await agent.leaveGift(aNote(" \n "));
        const long = await agent.leaveGift(aNote("x".repeat(141)));

        const broken = await agent.leaveGift({
          ...aPicture(),
          picture: tinyJpeg().subarray(0, 300),
        });

        return {
          open: agent.readGifts()?.open,
          whys: [empty, blank, long, broken].map((left) => whyOf(left.answer)),
        };
      }
    );

    expect(result.whys).toStrictEqual(["closed", "empty", "empty", "picture"]);
    expect(result.open).toBeTruthy();
  });
});

const text = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => String.fromCodePoint(byte)).join("");

/** The networks two households are on, as the Worker would name them. */
const HOME = "203.0.113.77";
const AWAY = "2001:db8:12:34";

/** A note from somebody new each time, with no cookie, sent from a network. */
const fromNetwork = (from: string, note = "Hello from our house."): Offer => ({
  ...aNote(note),
  from,
});

/** Everything the world has written down, as one piece of text. */
const everythingStored = (sql: SqlStorage): string => {
  const tables = sql
    .exec<{ name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'`
    )
    .toArray();

  return JSON.stringify(
    tables.map(({ name }) => sql.exec(`SELECT * FROM "${name}"`).toArray())
  );
};

describe("what may be left from one address", () => {
  it("is only so much in a day, whoever leaves it", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("one-household"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const whys: string[] = [];

        // Each is from a new visitor, as one who throws the cookie away is.
        for (let left = 0; left <= GIFTS_PER_ADDRESS; left += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one after another, as visitors would.
          const next = await agent.leaveGift(fromNetwork(HOME));
          whys.push(whyOf(next.answer));
        }

        const here = await agent.readOwnGifts(null, HOME);
        const there = await agent.readOwnGifts(null, AWAY);
        const unknown = await agent.readOwnGifts(null, null);
        const elsewhere = await agent.leaveGift(fromNetwork(AWAY));
        const nowhere = await agent.leaveGift(aNote("From who knows where."));

        return {
          left: [here.left, there.left, unknown.left],
          others: [elsewhere, nowhere].map((left) => whyOf(left.answer)),
          whys,
        };
      }
    );

    expect(result.whys).toStrictEqual([
      ...Array.from({ length: GIFTS_PER_ADDRESS }, () => "ok"),
      "limit",
    ]);
    // Somebody new at that address has nothing to leave. Anywhere else, and
    // where nothing says where a visitor is, it is the visitor's own count.
    expect(result.left).toStrictEqual([
      0,
      GIFTS_PER_VISITOR,
      GIFTS_PER_VISITOR,
    ]);
    expect(result.others).toStrictEqual(["ok", "ok"]);
  });

  it("is one thing less for each left there, and never more than a visitor's own", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("shared-house"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const first = await agent.leaveGift(fromNetwork(HOME));
        const cookie = cookieOf(first.sealed);

        return {
          // The one who left it has left their own for the day.
          theirs: await agent.readOwnGifts(cookie, HOME),
          // Somebody else in the house still has theirs.
          other: await agent.readOwnGifts(null, HOME),
          // And the one who left it has nothing more to leave anywhere.
          roaming: await agent.leaveGift({
            ...fromNetwork(AWAY),
            cookie,
          }),
        };
      }
    );

    expect(result.theirs.left).toBe(0);
    expect(result.other.left).toBe(GIFTS_PER_VISITOR);
    expect(whyOf(result.roaming.answer)).toBe("limit");
  });

  it("is nothing once enough tries from there have failed the check", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("rude-house"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useJudge(judging(KEEPS));
        agent.useGiftChecks({
          picture: trustWords,
          words: (said) => Promise.resolve(!said.includes("horrid")),
        });
        const whys: string[] = [];

        // Each try is a new visitor's first, so no visitor runs out of tries.
        for (let tried = 0; tried <= TRIES_PER_ADDRESS; tried += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one after another, as visitors would.
          const next = await agent.leaveGift(
            fromNetwork(HOME, "A horrid one.")
          );

          whys.push(whyOf(next.answer));
        }

        const kind = await agent.leaveGift(fromNetwork(HOME, "A kind one."));
        const neighbour = await agent.leaveGift(fromNetwork(AWAY, "Hello."));

        return {
          others: [kind, neighbour].map((left) => whyOf(left.answer)),
          whys,
        };
      }
    );

    expect(result.whys).toStrictEqual([
      ...Array.from({ length: TRIES_PER_ADDRESS }, () => "unfit"),
      "limit",
    ]);
    // Nothing more is taken from there today, however kind. Next door is
    // not held to it.
    expect(result.others).toStrictEqual(["limit", "ok"]);
  });

  it("is not passed by two things sent at once when one more may be left", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("crowded-house"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useJudge(judging(KEEPS));
        agent.useGiftChecks(TRUSTING);

        for (let left = 1; left < GIFTS_PER_ADDRESS; left += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one after another, as visitors would.
          await agent.leaveGift(fromNetwork(HOME));
        }

        // Two more are checked at once, and neither is through first.
        agent.useGiftChecks({ picture: trustWords, words: passingTogether(2) });

        const both = await Promise.all([
          agent.leaveGift(fromNetwork(HOME)),
          agent.leaveGift(fromNetwork(HOME)),
        ]);

        return {
          waiting: state.storage.sql
            .exec(
              "SELECT COUNT(*) AS total FROM gifts WHERE status = 'waiting'"
            )
            .one().total,
          whys: both.map((left) => whyOf(left.answer)).toSorted(),
        };
      }
    );

    expect(result.whys).toStrictEqual(["limit", "ok"]);
    expect(result.waiting).toBe(GIFTS_PER_ADDRESS);
  });

  it("is not passed by several tries sent at once that all fail the check", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("rude-crowd"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useJudge(judging(KEEPS));
        agent.useGiftChecks({
          picture: trustWords,
          words: () => Promise.resolve(false),
        });

        for (let tried = 1; tried < TRIES_PER_ADDRESS; tried += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one after another, as visitors would.
          await agent.leaveGift(fromNetwork(HOME));
        }

        // Three more are checked at once, with room for one.
        agent.useGiftChecks({
          picture: trustWords,
          words: answeringTogether(3, false),
        });

        const all = await Promise.all([
          agent.leaveGift(fromNetwork(HOME)),
          agent.leaveGift(fromNetwork(HOME)),
          agent.leaveGift(fromNetwork(HOME)),
        ]);

        return {
          tried: state.storage.sql
            .exec("SELECT COUNT(*) AS total FROM gifts")
            .one().total,
          whys: all.map((left) => whyOf(left.answer)).toSorted(),
        };
      }
    );

    expect(result.whys).toStrictEqual(["limit", "limit", "unfit"]);
    expect(result.tried).toBe(TRIES_PER_ADDRESS);
  });

  it("is counted by a mark for the day, and the address is written down nowhere", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("unlisted-house"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useJudge(judging(KEEPS));
        agent.useGiftChecks({
          picture: trustWords,
          words: (said) => Promise.resolve(!said.includes("horrid")),
        });
        await agent.leaveGift(fromNetwork(HOME));
        await agent.leaveGift(fromNetwork(AWAY, "A horrid one."));
        await agent.leaveGift(aNote("From who knows where."));
        const today = spendingDayStart(Date.now());
        const secret = loadSeal(sql) ?? "";

        return {
          marks: await Promise.all([
            markOf(secret, HOME, today),
            markOf(secret, AWAY, today),
          ]),
          sources: sql
            .exec("SELECT source FROM gifts ORDER BY real_at, rowid")
            .toArray()
            .map((row) => row.source),
          stored: everythingStored(sql),
        };
      }
    );

    // What was let in and what was turned away are both counted by the mark,
    // and a gift from nowhere that is known has none.
    expect(result.sources).toStrictEqual([...result.marks, null]);
    expect(result.stored).toContain(result.marks[0]);
    expect(result.stored).not.toContain(HOME);
    expect(result.stored).not.toContain(AWAY);
  });

  it("is forgotten when the day is over, and the count begins again", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("next-day-house"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));

        for (let left = 0; left < GIFTS_PER_ADDRESS; left += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one after another, as visitors would.
          await agent.leaveGift(fromNetwork(HOME));
        }

        const today = spendingDayStart(Date.now());

        const sources = (): unknown[] =>
          sql
            .exec("SELECT DISTINCT source FROM gifts")
            .toArray()
            .map((row) => row.source);

        // Later the same day, nothing is forgotten yet.
        agent.prune(today + REAL_DAY_MS - 1);
        const sameDay = sources();
        const spent = await agent.readOwnGifts(null, HOME);
        agent.prune(today + REAL_DAY_MS);

        return {
          after: sources(),
          fresh: await agent.readOwnGifts(null, HOME),
          sameDay,
          spent: spent.left,
        };
      }
    );

    expect(result.sameDay).toHaveLength(1);
    expect(result.sameDay).not.toContain(null);
    expect(result.spent).toBe(0);
    expect(result.after).toStrictEqual([null]);
    expect(result.fresh.left).toBe(GIFTS_PER_VISITOR);
  });
});

describe("a picture left for Bigfish", () => {
  it("is kept without the camera's notes, and shown to the judge alone", async () => {
    const shown: Offering[] = [];
    const checked: string[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName(CREATURE_NAME),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        const target: Target = { place: "hollow" };
        agent.useMind(seeker([], target));
        agent.useGiftChecks({
          picture: (url) => {
            checked.push(url);

            return Promise.resolve(true);
          },
          words: trustWords,
        });
        agent.useJudge(
          judging(
            { caption: "A capybara asleep in the sun.", outcome: "kept" },
            shown
          )
        );
        const left = await agent.leaveGift(aPicture());
        target.place = placeOf(left.answer);
        const id = left.answer.ok ? left.answer.gift.id : "";
        const before = agent.giftPicture(id);
        const stored = await env.PICTURES.get(`gifts/${id}.jpg`);
        const bytes = new Uint8Array((await stored?.arrayBuffer()) ?? []);
        const visited = await visit(agent, nextDayAt(Date.now()));

        return {
          after: agent.giftPicture(id),
          before,
          id,
          kept: agent.readGifts()?.kept,
          stored: text(bytes),
          visited,
        };
      }
    );

    expect(result.stored).toContain("JFIF");
    expect(result.stored).not.toContain("Exif");
    expect(checked).toStrictEqual([shown[0]?.picture]);
    expect(
      shown[0]?.picture?.startsWith("data:image/jpeg;base64,")
    ).toBeTruthy();
    expect(result).toMatchObject({
      after: `gifts/${result.id}.jpg`,
      before: null,
      kept: [{ caption: "A capybara asleep in the sun.", kind: "picture" }],
      visited: { started: true, told: true },
    });
  });

  it("is served to anyone once Bigfish has kept it, and the page says so", async () => {
    const page = await exports.default.fetch(
      new Request(`${ORIGIN}/api/gifts`)
    );

    const body: { open: boolean; siteKey: string; kept: { id: string }[] } =
      await page.json();

    const picture = await exports.default.fetch(
      new Request(`${ORIGIN}/api/gifts/${body.kept[0]?.id}.jpg`)
    );

    const missing = await exports.default.fetch(
      new Request(
        `${ORIGIN}/api/gifts/11111111-2222-4333-8444-555555555555.jpg`
      )
    );

    const mine = await exports.default.fetch(
      new Request(`${ORIGIN}/api/gifts/mine`)
    );

    expect(body).toMatchObject({
      open: true,
      siteKey: "1x00000000000000000000AA",
    });
    expect(picture.headers.get("Content-Type")).toBe("image/jpeg");
    expect(text(new Uint8Array(await picture.arrayBuffer()))).toContain("JFIF");
    expect(missing.status).toBe(404);
    await expect(mine.json()).resolves.toStrictEqual({
      gifts: [],
      left: GIFTS_PER_VISITOR,
    });
  });

  it("is gone from everywhere once an admin removes it", async () => {
    const listed = await asAdmin("/api/admin/gifts");
    const before: AdminGifts = await listed.json();
    const [kept] = before.gifts;
    const id = kept?.id ?? "";
    const remove = JSON.stringify({ id });
    const removing = await asAdmin("/api/admin/gifts/remove", remove);
    const removal: GiftRemoval = await removing.json();
    const again = await asAdmin("/api/admin/gifts/remove", remove);

    const unknown = await asAdmin(
      "/api/admin/gifts/remove",
      JSON.stringify({ id: "11111111-2222-4333-8444-555555555555" })
    );

    const stranger = await exports.default.fetch(
      new Request(`${ORIGIN}/api/admin/gifts`)
    );

    const page = await exports.default.fetch(
      new Request(`${ORIGIN}/api/gifts`)
    );

    const picture = await exports.default.fetch(
      new Request(`${ORIGIN}/api/gifts/${id}.jpg`)
    );

    const relisted = await asAdmin("/api/admin/gifts");
    const after: AdminGifts = await relisted.json();

    expect([before, removal]).toMatchObject([
      {
        gifts: [{ from: "Sam", pictured: true, shown: true, state: "kept" }],
        total: 1,
      },
      {
        gift: { caption: "A capybara asleep in the sun.", from: "Sam", id },
        lines: 1,
        ok: true,
      },
    ]);
    expect([
      removing.status,
      again.status,
      unknown.status,
      stranger.status,
      picture.status,
    ]).toStrictEqual([200, 409, 404, 401, 404]);
    await expect(page.json()).resolves.toMatchObject({ kept: [] });
    await expect(env.PICTURES.head(`gifts/${id}.jpg`)).resolves.toBeNull();
    expect(after.gifts).toStrictEqual([
      {
        caption: null,
        from: "",
        id,
        kind: "picture",
        leftAt: kept?.leftAt,
        note: null,
        pictured: false,
        place: kept?.place,
        shown: false,
        state: "removed",
      },
    ]);
  });

  it("is deleted when Bigfish lets it go", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("picky"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        const target: Target = { place: "hollow" };
        const seen: Observation[] = [];
        agent.useMind(seeker(seen, target));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging({ caption: "A blur.", outcome: "gone" }));
        const left = await agent.leaveGift(aPicture());
        target.place = placeOf(left.answer);
        const id = left.answer.ok ? left.answer.gift.id : "";
        const before = await env.PICTURES.head(`gifts/${id}.jpg`);
        await visit(agent, nextDayAt(Date.now()));

        return {
          after: await env.PICTURES.head(`gifts/${id}.jpg`),
          before: before !== null,
          news: seen.at(-1)?.news.map((event) => event.text),
          onMap: agent.state?.gifts,
          shown: agent.giftPicture(id),
        };
      }
    );

    expect(result).toMatchObject({ after: null, before: true, shown: null });
    expect(result.onMap).toStrictEqual([]);
    expect(result.news).toContain(
      "Bigfish found a picture from Sam in the letterbox, had a look and let the wind take it."
    );
  });

  it("cannot be looked at if it has gone missing from the bucket", async () => {
    const shown: Offering[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mislaid"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const target: Target = { place: "hollow" };
        agent.useMind(seeker([], target));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS, shown));
        const left = await agent.leaveGift(aPicture());
        target.place = placeOf(left.answer);
        const id = left.answer.ok ? left.answer.gift.id : "";
        await env.PICTURES.delete(`gifts/${id}.jpg`);
        const visited = await visit(agent, nextDayAt(Date.now()));

        return {
          rows: state.storage.sql
            .exec("SELECT status, attempts, error FROM gifts")
            .toArray(),
          visited,
        };
      }
    );

    expect(result.visited).toMatchObject({ started: true, told: false });
    // The judge is shown nothing, and the gift is left to be tried again.
    expect(shown).toStrictEqual([]);
    expect(result.rows).toStrictEqual([
      {
        attempts: 1,
        error: "The picture has gone missing.",
        status: "waiting",
      },
    ]);
  });

  it("is deleted at the next look if it could not be when it was let go, and holds nothing up", async () => {
    const shut = new Error("The bucket is shut.");
    const deleting = vi.spyOn(env.PICTURES, "delete");
    const noticed = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("stuck-fast"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(seeker([], { place: LETTERBOX_PLACE }));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging({ caption: "A blur.", outcome: "gone" }));
        // Two visitors: a picture, and after it a note.
        await agent.leaveGift(aPicture());
        await agent.leaveGift(aNote("Hello."));
        deleting.mockRejectedValueOnce(shut);
        const before = await picturesStored();
        const visited = await visit(agent, nextDayAt(Date.now()));
        const busy = agent.readAdmin()?.loop.busy;
        const stuck = rowsOf(state.storage.sql);
        const next = agent.startJudging(visited.there + 3 * MINUTE);
        await agent.whenJudged();

        return {
          busy,
          left: (await picturesStored()) - before,
          next,
          rows: rowsOf(state.storage.sql),
          stuck,
          visited,
        };
      }
    );

    const warned = noticed.mock.calls.map(([line]) => String(line));
    deleting.mockRestore();
    noticed.mockRestore();

    expect(warned).toContain(
      "A picture that is not to be kept could not be deleted: The bucket is shut."
    );
    expect(result).toMatchObject({
      busy: [],
      next: true,
      visited: { started: true, told: true },
    });
    // What became of the picture was written down before it was deleted,
    // and its gift went on knowing where the picture was.
    expect(result.stuck).toStrictEqual([
      { kind: "picture", outcome: "gone", status: "judged", stored: 1 },
      { kind: "note", outcome: null, status: "waiting", stored: 0 },
    ]);
    // So the next look, at the note, found it and deleted it.
    expect(result.rows).toStrictEqual([
      { kind: "picture", outcome: "gone", status: "judged", stored: 0 },
      { kind: "note", outcome: "gone", status: "judged", stored: 0 },
    ]);
    expect(result.left).toBe(-1);
  });

  it("is noticed in the logs if looking at it fails outright, and the look is not left under way", async () => {
    const broken = new Error("Nothing could be begun.");
    const noticed = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("not-begun"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(seeker([], { place: LETTERBOX_PLACE }));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        await agent.leaveGift(aPicture());
        const beginning = vi.spyOn(agent, "runFiber");
        beginning.mockRejectedValueOnce(broken);
        const visited = await visit(agent, nextDayAt(Date.now()));
        beginning.mockRestore();
        const busy = agent.readAdmin()?.loop.busy;
        // The look was abandoned, as one is that a restart cuts short.
        await agent.onStart();

        return { busy, rows: rowsOf(state.storage.sql), visited };
      }
    );

    const errors = noticed.mock.calls;
    noticed.mockRestore();

    expect(errors).toContainEqual(["Looking at a gift failed.", broken]);
    expect(result).toMatchObject({ busy: [], visited: { started: true } });
    expect(result.rows).toStrictEqual([
      { kind: "picture", outcome: null, status: "waiting", stored: 1 },
    ]);
  });

  it("is deleted as the world wakes, if it could not be when it was let go", async () => {
    const deleting = vi.spyOn(env.PICTURES, "delete");
    const noticed = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("stuck-overnight"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(seeker([], { place: LETTERBOX_PLACE }));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging({ caption: "A blur.", outcome: "gone" }));
        const left = await agent.leaveGift(aPicture());
        const id = left.answer.ok ? left.answer.gift.id : "";
        deleting.mockRejectedValueOnce(new Error("The bucket is shut."));
        await visit(agent, nextDayAt(Date.now()));
        const stuck = await env.PICTURES.head(`gifts/${id}.jpg`);
        await agent.onStart();

        return {
          rows: rowsOf(state.storage.sql),
          stuck: stuck !== null,
          woke: await env.PICTURES.head(`gifts/${id}.jpg`),
        };
      }
    );

    deleting.mockRestore();
    noticed.mockRestore();

    expect(result).toStrictEqual({
      rows: [{ kind: "picture", outcome: "gone", status: "judged", stored: 0 }],
      stuck: true,
      woke: null,
    });
  });

  it("leaves nothing behind it when it cannot be put away", async () => {
    const shut = new Error("The bucket is shut.");
    const putting = vi.spyOn(env.PICTURES, "put");

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("no-room"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const before = await picturesStored();
        putting.mockRejectedValueOnce(shut);

        const [refused] = await Promise.allSettled([
          agent.leaveGift(aPicture()),
        ]);

        return {
          left: (await picturesStored()) - before,
          refused: refused.status === "rejected" ? refused.reason : null,
          rows: rowsOf(state.storage.sql),
          waiting: agent.readGifts()?.waiting,
        };
      }
    );

    putting.mockRestore();

    expect(result.refused).toBe(shut);
    // It is a try that was turned away, and its picture is nowhere.
    expect(result.rows).toStrictEqual([
      { kind: "picture", outcome: "unfit", status: "judged", stored: 0 },
    ]);
    expect(result).toMatchObject({ left: 0, waiting: 0 });
  });

  it("is not taken out of the letterbox while its picture is still on its way to the bucket", async () => {
    const put = env.PICTURES.put.bind(env.PICTURES);
    const putting = vi.spyOn(env.PICTURES, "put");
    const away = { arrive: (): void => undefined };

    // oxlint-disable-next-line promise/avoid-new -- the test ends it by hand.
    const arrived = new Promise<void>((resolve) => {
      away.arrive = resolve;
    });

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("on-its-way"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useMind(seeker([], { place: "hollow" }));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        // Bigfish is home and awake, beside the letterbox, before it comes.
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        const there = morning + WALK_MS;
        await agent.beatAt(there);

        putting.mockImplementationOnce(async (...sent) => {
          await arrived;

          return await put(...sent);
        });

        const leaving = agent.leaveGift(aPicture());
        await vi.waitFor(() => {
          expect(putting).toHaveBeenCalledOnce();
        });
        const early = agent.startJudging(there + 1000);
        const waiting = agent.readGifts()?.waiting;
        away.arrive();
        await leaving;
        const started = agent.startJudging(there + 2000);
        await agent.whenJudged();

        return {
          early,
          rows: state.storage.sql
            .exec("SELECT status, attempts, error FROM gifts")
            .toArray(),
          started,
          waiting,
        };
      }
    );

    putting.mockRestore();

    // It waits where it is, written down, until its picture is put away.
    expect(result).toMatchObject({ early: false, started: true, waiting: 1 });
    // Looked at once, with its picture there to be shown.
    expect(result.rows).toStrictEqual([
      { attempts: 1, error: null, status: "judged" },
    ]);
  });
});

describe("a gift an admin takes off the island", () => {
  it("goes from the map, the diary and what Bigfish has yet to be told", async () => {
    const seen: Observation[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("taken"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const target: Target = { place: "hollow" };
        agent.useMind(seeker(seen, target));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS));
        const left = await agent.leaveGift(aNote("Something unkind."));
        target.place = placeOf(left.answer);
        const id = left.answer.ok ? left.answer.gift.id : "";
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        const there = morning + WALK_MS;
        await agent.beatAt(there);
        agent.startJudging(there);
        await agent.whenJudged();
        agent.tellGifts(there + 10_000);
        const told = agent.state?.events.map((event) => event.text);
        const removal = await agent.removeGift(id);
        await agent.beatAt(there + 2 * MINUTE);

        return {
          again: await agent.removeGift(id),
          diary: JSON.stringify(agent.readDiary(null)),
          events: agent.state?.events.map((event) => event.text),
          kept: agent.readGifts()?.kept,
          mine: await agent.readOwnGifts(cookieOf(left.sealed), null),
          news: seen.flatMap((observation) =>
            observation.news.map((event) => event.text)
          ),
          onMap: agent.state?.gifts,
          removal,
          rows: state.storage.sql
            .exec(
              `SELECT name, note, status, outcome, dollars,
                      removed_at IS NOT NULL AS removed FROM gifts`
            )
            .toArray(),
          told,
        };
      }
    );

    expect(result).toMatchObject({
      again: { ok: false, why: "removed" },
      kept: [],
      mine: {
        gifts: [{ fate: "unfit", kind: "note" }],
        left: GIFTS_PER_VISITOR - 1,
      },
      onMap: [],
      removal: {
        gift: { from: "Sam", note: "Something unkind.", state: "kept" },
        lines: 1,
        ok: true,
      },
    });
    expect(result.told?.some(isUnkind)).toBeTruthy();
    expect([
      result.events?.some(isUnkind),
      result.news.some(isUnkind),
      isUnkind(result.diary),
    ]).toStrictEqual([false, false, false]);
    expect(result.rows).toStrictEqual([
      {
        dollars: 0.001,
        name: "",
        note: null,
        outcome: "unfit",
        removed: 1,
        status: "judged",
      },
    ]);
  });

  it("is not there to remove if it was a try turned away at the door, which still counts for nothing", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("turned-away"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useJudge(judging(KEEPS));
        agent.useGiftChecks({
          picture: trustWords,
          words: () => Promise.resolve(false),
        });
        const tried = await agent.leaveGift(aNote("Something horrid."));
        const cookie = cookieOf(tried.sealed);
        const [listed] = agent.listGifts(5).gifts;
        const removal = await agent.removeGift(listed?.id ?? "");

        return {
          listed: listed?.state,
          mine: await agent.readOwnGifts(cookie, null),
          removal,
          removed: state.storage.sql
            .exec("SELECT removed_at IS NOT NULL AS removed FROM gifts")
            .toArray(),
        };
      }
    );

    expect(result.listed).toBe("refused");
    expect(result.removal).toStrictEqual({ ok: false, why: "refused" });
    expect(result.removed).toStrictEqual([{ removed: 0 }]);
    // Nothing was left, so the day's gift is still to leave.
    expect(result.mine.left).toBe(GIFTS_PER_VISITOR);
  });

  it("is never found if it goes before Bigfish comes by", async () => {
    const seen: Observation[] = [];
    const shown: Offering[] = [];

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("taken-early"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        const target: Target = { place: "hollow" };
        agent.useMind(seeker(seen, target));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(judging(KEEPS, shown));
        const left = await agent.leaveGift(aNote("Not for the island."));
        target.place = placeOf(left.answer);
        const id = left.answer.ok ? left.answer.gift.id : "";
        const waiting = agent.state?.gifts?.length;
        const removal = await agent.removeGift(id);
        const visited = await visit(agent, nextDayAt(Date.now()));

        return {
          listed: agent.listGifts(5),
          onMap: agent.state?.gifts,
          page: agent.readGifts(),
          removal,
          visited,
          waiting,
        };
      }
    );

    expect(result).toMatchObject({
      listed: {
        gifts: [{ from: "", note: null, state: "removed" }],
        total: 1,
      },
      onMap: [],
      page: { kept: [], waiting: 0 },
      removal: {
        gift: { note: "Not for the island.", shown: false, state: "waiting" },
        lines: 0,
        ok: true,
      },
      visited: { started: false, told: false },
      waiting: 1,
    });
    expect(shown).toStrictEqual([]);
    expect(
      seen.flatMap((observation) => observation.news).map((event) => event.kind)
    ).not.toContain("gift");
  });
});

describe("a gift that is removed while Bigfish is looking at it", () => {
  it("waits for the look to end, and goes all the same", async () => {
    const seen: Observation[] = [];
    const looking = heldLook();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("taken-midway"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const target: Target = { place: "hollow" };
        agent.useMind(seeker(seen, target));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(() => looking.promise);
        const left = await agent.leaveGift(aNote("Caught in the act."));
        target.place = placeOf(left.answer);
        const id = left.answer.ok ? left.answer.gift.id : "";
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        const there = morning + WALK_MS;
        await agent.beatAt(there);
        const started = agent.startJudging(there);
        const removing = agent.removeGift(id);

        const during = state.storage.sql
          .exec("SELECT status, note FROM gifts")
          .toArray();

        looking.end({ judged: KEEPS, spend: SPEND });
        const removal = await removing;

        return {
          during,
          kept: agent.readGifts()?.kept,
          removal,
          rows: state.storage.sql
            .exec("SELECT status, outcome, note FROM gifts")
            .toArray(),
          started,
          told: agent.tellGifts(there + 10_000),
        };
      }
    );

    expect(result.started).toBeTruthy();
    expect(result.during).toStrictEqual([
      { note: "Caught in the act.", status: "judging" },
    ]);
    expect(result.removal).toMatchObject({
      gift: { shown: false, state: "kept" },
      lines: 0,
      ok: true,
    });
    expect(result.rows).toStrictEqual([
      { note: null, outcome: "unfit", status: "judged" },
    ]);
    expect([result.kept, result.told]).toStrictEqual([[], false]);
  });
});

describe("a gift that cannot be looked at", () => {
  it("is left for a while, tried again, and lost in the end", async () => {
    const result = await runInDurableObject(
      env.CreatureAgent.getByName("unlucky"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        const target: Target = { place: "hollow" };
        const seen: Observation[] = [];
        agent.useMind(seeker(seen, target));
        agent.useGiftChecks(TRUSTING);
        agent.useJudge(() =>
          Promise.reject(new TurnError("The judge was out.", SPEND))
        );
        const left = await agent.leaveGift(aNote("Hello?"));
        target.place = placeOf(left.answer);
        const first = await visit(agent, nextDayAt(Date.now()));
        const tooSoon = agent.startJudging(first.there + MINUTE);
        const tries: boolean[] = [];

        for (const later of [11, 22, 33]) {
          tries.push(agent.startJudging(first.there + later * MINUTE));
          // oxlint-disable-next-line no-await-in-loop -- one try after another.
          await agent.whenJudged();
        }

        const told = agent.tellGifts(first.there + 34 * MINUTE);

        return {
          first,
          rows: state.storage.sql
            .exec("SELECT status, outcome, attempts, error, dollars FROM gifts")
            .toArray(),
          text: agent.state?.events[0]?.text,
          told,
          tooSoon,
          tries,
        };
      }
    );

    expect(result).toMatchObject({
      first: { started: true, told: false },
      told: true,
      tooSoon: false,
      tries: [true, true, false],
    });
    expect(result.rows).toStrictEqual([
      {
        attempts: 3,
        dollars: 0.003,
        error: "The judge was out.",
        outcome: "lost",
        status: "judged",
      },
    ]);
    expect(result.text).toBe(
      "Something was left in the letterbox for Bigfish, but the wind took it before Bigfish could look."
    );
  });
});

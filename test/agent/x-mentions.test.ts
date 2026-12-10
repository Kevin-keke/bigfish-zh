import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";

import type { CreatureAgent } from "../../src/server/creature-agent.ts";
import { loadX } from "../../src/server/db/store.ts";
import type { Judge, Offering, Outcome } from "../../src/server/jobs/gifts.ts";
import { TurnError } from "../../src/server/mind/mind.ts";
import {
  MENTIONS_EVERY_MS,
  MENTIONS_READ_PER_DAY,
  MENTION_RETRY_MS,
  MENTION_WAITS_MS,
} from "../../src/server/x.ts";
import { MINUTE } from "../../src/world/clock.ts";
import { REPLIES_PER_DAY } from "../../src/world/posts.ts";
import type { Account, FakeX } from "../fake-x-api.ts";
import { PIKKU } from "../fake-x-api.ts";
import {
  KEEPS,
  MO,
  SAM,
  SPEND,
  judging,
  mentionsIn,
  newsIn,
  playing,
  postsIn,
  pretendX,
  signIn,
  wakeOnX,
} from "./on-x.ts";

const REAL_DAY_MS = 86_400_000;
const REAL_HOUR_MS = 3_600_000;

/** Each time X was asked what has been written to Bigfish. */
const reads = (x: FakeX) =>
  x.sent.filter((sent) => sent.address.endsWith("/mentions"));

/** Someone else who writes to Bigfish, told apart by a number. */
const someone = (number: number): Account => ({
  id: String(400 + number),
  username: `visitor_${number}`,
});

/** Asks X what has been written, and waits for it to be taken in. */
const read = async (agent: CreatureAgent, real: number): Promise<boolean> => {
  const asked = agent.checkMentions(real);
  await agent.whenX();

  return asked;
};

/** Looks at the next thing written, and waits for the look to be over. */
const look = async (agent: CreatureAgent, real: number): Promise<boolean> => {
  const looked = agent.startWeighing(real);
  await agent.whenX();

  return looked;
};

/** What the judge makes of a note with one of these words in it. */
const VERDICTS: ReadonlyMap<string, Outcome> = new Map([
  ["pizza", "food"],
  ["advert", "gone"],
  ["rude", "unfit"],
]);

/** A judge that goes by a word in the note, and keeps anything else. */
const choosy =
  (shown: Offering[]): Judge =>
  (offering) => {
    shown.push(offering);

    const [, outcome = "kept"] =
      [...VERDICTS].find(([word]) => offering.note?.includes(word)) ?? [];

    return Promise.resolve({
      judged: { caption: null, outcome },
      spend: SPEND,
    });
  };

/** How the one thing written stands, and what looking at it has cost. */
const cost = (sql: SqlStorage) =>
  sql.exec("SELECT status, why, text, attempts, dollars FROM x_mentions").one();

/** A judge that cannot look at anything, and is charged for trying. */
const broken: Judge = () =>
  Promise.reject(new TurnError("The judge fell over.", SPEND));

describe("what is written to Bigfish on X", () => {
  it("is read, looked at as a note is, and told to Bigfish with who wrote it", async () => {
    const x = pretendX();
    const shown: Offering[] = [];
    const played = playing();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-told"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        const morning = await wakeOnX(agent, x, played, judging(KEEPS, shown));
        const real = Date.now();

        x.write({
          from: SAM,
          id: "5001",
          text: "@bigfish_world hello from\nthe mainland! https://t.co/abc123",
        });

        // One look at a time, of each kind, and each thing is told once.
        const asked = [agent.checkMentions(real), agent.checkMentions(real)];
        await agent.whenX();
        const taken = mentionsIn(sql);
        const looked = [agent.startWeighing(real), agent.startWeighing(real)];
        await agent.whenX();

        const told = [
          agent.tellMentions(morning, real),
          agent.tellMentions(morning, real),
        ];

        await agent.beatAt(morning);

        return {
          asked,
          looked,
          news: newsIn(sql),
          page: agent.readAdmin(),
          taken,
          told,
        };
      }
    );

    const text = "hello from the mainland!";

    expect(result).toMatchObject({
      asked: [true, false],
      looked: [true, false],
      // What looking at it cost is counted with the gifts.
      page: {
        money: { days: [{ gifts: 0.001 }], spentToday: 0.001 },
        x: { read: 1, waiting: 1 },
      },
      taken: [{ handle: "sam", id: "5001", status: "new", text, why: null }],
      told: [true, false],
    });
    expect(played.checked).toStrictEqual([`sam: ${text}`]);
    expect(shown).toStrictEqual([
      { from: "sam", kind: "note", note: text, picture: null },
    ]);
    expect(result.news).toStrictEqual([
      {
        kind: "mention",
        link: null,
        text: `@sam wrote to Bigfish on X: “${text}”`,
      },
    ]);
    expect(played.seen[0]).toMatchObject({
      news: expect.arrayContaining([
        expect.objectContaining({ kind: "mention" }),
      ]),
      x: { repliesLeft: 100, waiting: [{ from: "sam", text }] },
    });
  });

  it("is asked for again a quarter of an hour on, and only for what is newer", async () => {
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-again"),
      async (agent: CreatureAgent, state) => {
        await wakeOnX(agent, x, playing());
        const real = Date.now();
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        await read(agent, real);
        x.write({ from: MO, id: "5002", text: "@bigfish_world good morning" });
        const soon = await read(agent, real + MENTIONS_EVERY_MS - 1);
        const later = await read(agent, real + MENTIONS_EVERY_MS);

        return {
          kept: loadX(state.storage.sql),
          later,
          soon,
          taken: mentionsIn(state.storage.sql),
        };
      }
    );

    expect(result).toMatchObject({
      kept: { sinceId: "5002" },
      later: true,
      soon: false,
      taken: [{ id: "5001" }, { id: "5002" }],
    });
    expect(reads(x).map((sent) => sent.query)).toStrictEqual([
      {
        expansions: "author_id,in_reply_to_user_id",
        max_results: "10",
        start_time: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u),
      },
      {
        expansions: "author_id,in_reply_to_user_id",
        max_results: "10",
        since_id: "5001",
      },
    ]);
  });

  it("is let go at the door if it is not something written to Bigfish", async () => {
    const x = pretendX();
    const shown: Offering[] = [];

    const taken = await runInDurableObject(
      env.CreatureAgent.getByName("mention-sifted"),
      async (agent: CreatureAgent, state) => {
        await wakeOnX(agent, x, playing(), judging(KEEPS, shown));
        const real = Date.now();
        x.write({
          from: PIKKU,
          id: "5001",
          text: "Me, @bigfish_world, again.",
        });
        x.write({
          from: SAM,
          id: "5002",
          text: "RT @bigfish_world: The tide.",
        });

        x.write({
          answers: MO,
          from: SAM,
          id: "5003",
          text: "@Mo_2 @bigfish_world what do you make of it?",
        });

        x.write({
          from: SAM,
          id: "5004",
          text: "@bigfish_world https://t.co/a1",
        });
        x.write({ from: MO, id: "5005", text: "@bigfish_world good morning" });

        x.write({
          from: SAM,
          id: "5006",
          text: "@bigfish_world say good morning to @Mo_2",
        });
        await read(agent, real);
        await look(agent, real);
        await look(agent, real);

        return mentionsIn(state.storage.sql);
      }
    );

    const gone = { handle: null, status: "dropped", text: null };

    expect(taken).toStrictEqual([
      { ...gone, id: "5001", why: "own" },
      { ...gone, id: "5002", why: "repost" },
      { ...gone, id: "5003", why: "aside" },
      { ...gone, id: "5004", why: "empty" },
      {
        handle: "Mo_2",
        id: "5005",
        status: "waiting",
        text: "good morning",
        why: null,
      },
      { ...gone, id: "5006", why: "aside" },
    ]);
    // Only the one that was written to Bigfish alone was ever shown to a model.
    expect(shown.map((offering) => offering.note)).toStrictEqual([
      "good morning",
    ]);
  });

  it("is let go when X does not say who wrote it", async () => {
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-unnamed"),
      async (agent: CreatureAgent, state) => {
        await wakeOnX(agent, x, playing());
        x.bare = true;
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        await read(agent, Date.now());

        return {
          page: agent.readAdmin(),
          taken: mentionsIn(state.storage.sql),
        };
      }
    );

    expect(result.taken).toStrictEqual([
      {
        handle: null,
        id: "5001",
        status: "dropped",
        text: null,
        why: "unnamed",
      },
    ]);
    // It was handed over, so it is counted against the day's share.
    expect(result.page?.x).toMatchObject({ read: 1, waiting: 0 });
  });

  it("is never taken from someone who has asked Bigfish to stop, and what they wrote before is let go", async () => {
    const x = pretendX();

    const played = playing([{ text: "Hello, Sam.", to: "sam", type: "reply" }]);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-stop"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        const morning = await wakeOnX(agent, x, played);
        const real = Date.now();
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        await read(agent, real);
        await look(agent, real);
        const waiting = mentionsIn(sql).map((row) => row.status);
        x.write({
          from: SAM,
          id: "5002",
          text: "@bigfish_world STOP replying!",
        });
        await read(agent, real + MENTIONS_EVERY_MS);
        x.write({ from: SAM, id: "5003", text: "@bigfish_world hello again" });
        await read(agent, real + 2 * MENTIONS_EVERY_MS);
        await agent.beatAt(morning);

        return {
          quiet: sql.exec("SELECT author FROM x_quiet").toArray(),
          taken: mentionsIn(sql),
          waiting,
        };
      }
    );

    const gone = { handle: null, status: "dropped", text: null };

    expect(result.waiting).toStrictEqual(["waiting"]);
    expect(result.taken).toStrictEqual([
      { ...gone, handle: "sam", id: "5001", why: "quiet" },
      { ...gone, id: "5002", why: "stop" },
      { ...gone, id: "5003", why: "quiet" },
    ]);
    expect(result.quiet).toStrictEqual([{ author: "301" }]);
    expect(played.results).toStrictEqual([
      { ok: false, reason: "Nothing from @sam is waiting for an answer." },
    ]);
    expect(x.posted).toStrictEqual([]);
  });

  it("takes two things a day from one person, and holds ten at once", async () => {
    const x = pretendX();

    const taken = await runInDurableObject(
      env.CreatureAgent.getByName("mention-crowded"),
      async (agent: CreatureAgent, state) => {
        await wakeOnX(agent, x, playing());
        const real = Date.now();

        for (const id of [5001, 5002, 5003]) {
          x.write({ from: SAM, id: String(id), text: "@bigfish_world hello!" });
        }

        // More than one asking of X brings, so it is asked twice.
        for (const [asking, numbers] of [
          [4, 5, 6, 7, 8],
          [9, 10, 11, 12, 13],
        ].entries()) {
          for (const number of numbers) {
            x.write({
              from: someone(number),
              id: String(5000 + number),
              text: "@bigfish_world hello!",
            });
          }

          // oxlint-disable-next-line no-await-in-loop -- one asking after another.
          await read(agent, real + asking * MENTIONS_EVERY_MS);
        }

        return mentionsIn(state.storage.sql);
      }
    );

    expect(taken.map((row) => [row.id, row.status, row.why])).toStrictEqual([
      ["5001", "new", null],
      ["5002", "new", null],
      // A third from one person in a day.
      ["5003", "dropped", "crowded"],
      ["5004", "new", null],
      ["5005", "new", null],
      ["5006", "new", null],
      ["5007", "new", null],
      ["5008", "new", null],
      ["5009", "new", null],
      ["5010", "new", null],
      ["5011", "new", null],
      // An eleventh and a twelfth, with ten held already.
      ["5012", "dropped", "crowded"],
      ["5013", "dropped", "crowded"],
    ]);
  });

  it("is not told to Bigfish if the check on words or the judge would not have it", async () => {
    const x = pretendX();
    const shown: Offering[] = [];
    const played = playing();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-judged"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        const morning = await wakeOnX(agent, x, played, choosy(shown));
        const real = Date.now();

        for (const [number, words] of [
          "something foul",
          "have some pizza",
          "an advert for boats",
          "something rude",
        ].entries()) {
          x.write({
            from: someone(number),
            id: String(5001 + number),
            text: `@bigfish_world ${words}`,
          });
        }

        await read(agent, real);

        for (let looks = 0; looks < 4; looks += 1) {
          // oxlint-disable-next-line no-await-in-loop -- one look after another.
          await look(agent, real);
        }

        return {
          news: newsIn(sql),
          taken: mentionsIn(sql),
          told: agent.tellMentions(morning, real),
        };
      }
    );

    expect(
      result.taken.map((row) => [row.status, row.why, row.text])
    ).toStrictEqual([
      ["dropped", "unfit", null],
      ["dropped", "food", null],
      ["dropped", "gone", null],
      ["dropped", "unfit", null],
    ]);
    // What the check turned away was never shown to the judge.
    expect(shown.map((offering) => offering.note)).toStrictEqual([
      "have some pizza",
      "an advert for boats",
      "something rude",
    ]);
    expect(played.checked).toHaveLength(4);
    expect([result.told, result.news]).toStrictEqual([false, []]);
  });

  it("is looked at again if looking at it goes wrong, and let go the second time", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-lost"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await wakeOnX(agent, x, playing(), broken);
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        const real = Date.now();
        await read(agent, real);
        await look(agent, real);
        const once = cost(sql);
        const soon = await look(agent, Date.now());
        const later = await look(agent, Date.now() + MENTION_RETRY_MS + 1000);

        return { later, once, soon, twice: cost(sql) };
      }
    );

    const said = warned.mock.calls.map(([line]) => String(line));
    warned.mockRestore();

    expect(result.once).toMatchObject({
      attempts: 1,
      status: "new",
      text: "hello!",
      why: null,
    });
    expect([result.soon, result.later]).toStrictEqual([false, true]);
    expect(result.twice).toMatchObject({
      attempts: 2,
      status: "dropped",
      text: null,
      why: "lost",
    });
    // Each try was charged for, and both are on record.
    expect(result.twice.dollars).toBeCloseTo(2 * SPEND.dollars, 9);
    expect(said).toStrictEqual([
      "Looking at what was written to Bigfish on X failed: The judge fell over.",
      "Looking at what was written to Bigfish on X failed: The judge fell over.",
    ]);
  });

  it("waits a day for an answer, and is then let go", async () => {
    const x = pretendX();
    const played = playing();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-lapsed"),
      async (agent: CreatureAgent, state) => {
        const morning = await wakeOnX(agent, x, played);
        const real = Date.now();
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        await read(agent, real);
        await look(agent, real);
        agent.tellMentions(morning, real + MENTION_WAITS_MS - 1);
        await agent.beatAt(morning);
        const told = agent.tellMentions(morning, real + MENTION_WAITS_MS + 1);
        await agent.beatAt(morning + 5 * MINUTE);

        return { taken: mentionsIn(state.storage.sql), told };
      }
    );

    expect(result.told).toBeFalsy();
    expect(result.taken).toMatchObject([{ id: "5001", status: "lapsed" }]);
    expect(played.seen.map((seen) => seen.x?.waiting.length)).toStrictEqual([
      1, 0,
    ]);
  });

  it("is forgotten a month after it is done with, and kept while it waits", async () => {
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-forgotten"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await wakeOnX(agent, x, playing());
        const real = Date.now();
        x.write({
          from: PIKKU,
          id: "5001",
          text: "Me, @bigfish_world, again.",
        });
        x.write({ from: SAM, id: "5002", text: "@bigfish_world hello!" });
        await read(agent, real);
        await look(agent, real);
        agent.prune(real + 29 * REAL_DAY_MS);
        const before = mentionsIn(sql).map((row) => row.id);
        agent.prune(real + 32 * REAL_DAY_MS);

        return { after: mentionsIn(sql).map((row) => row.id), before };
      }
    );

    expect(result).toStrictEqual({ after: ["5002"], before: ["5001", "5002"] });
  });

  it("leaves what looking at it cost on record when it is forgotten, and nothing of who wrote it", async () => {
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-cost-kept"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await wakeOnX(agent, x, playing(), choosy([]));
        const real = Date.now();
        x.write({
          from: SAM,
          id: "5001",
          text: "@bigfish_world something rude",
        });
        await read(agent, real);
        await look(agent, real);
        const before = agent.readAdmin()?.money.ever;
        agent.prune(real + 32 * REAL_DAY_MS);
        agent.prune(real + 33 * REAL_DAY_MS);

        return {
          after: agent.readAdmin()?.money.ever,
          before,
          kept: sql
            .exec(
              "SELECT id, author, handle, text, status, why FROM x_mentions"
            )
            .toArray(),
        };
      }
    );

    expect(result.before).toBeCloseTo(SPEND.dollars, 9);
    expect(result.after).toBeCloseTo(SPEND.dollars, 9);
    expect(result.kept).toStrictEqual([
      {
        author: null,
        handle: null,
        id: expect.stringMatching(/^forgotten-\d+$/u),
        status: "forgotten",
        text: null,
        why: "unfit",
      },
    ]);
  });

  it("is not asked for with nothing to look at it with, while Bigfish is paused, or past the day's share", async () => {
    const x = pretendX();

    const asked = await runInDurableObject(
      env.CreatureAgent.getByName("mention-not-asked"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        // A world with no model to judge what is written.
        await wakeOnX(agent, x, playing(), null);
        const real = Date.now();
        const unjudged = [await read(agent, real), await look(agent, real)];
        agent.useJudge(judging());
        agent.pause();
        const paused = [await read(agent, real), await look(agent, real)];
        await agent.resume(real);

        for (let count = 0; count < MENTIONS_READ_PER_DAY; count += 1) {
          sql.exec(
            `INSERT INTO x_mentions (id, real_at, status, why)
             VALUES (?, ?, 'dropped', 'own')`,
            String(7000 + count),
            real
          );
        }

        const full = await read(agent, real);
        const tomorrow = await read(agent, real + REAL_DAY_MS);

        return { full, paused, tomorrow, unjudged };
      }
    );

    expect(asked).toStrictEqual({
      full: false,
      paused: [false, false],
      tomorrow: true,
      unjudged: [false, false],
    });
    expect(reads(x)).toHaveLength(1);
  });

  it("notes the trouble when X cannot be asked, and loses nothing by it", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("mention-trouble"),
      async (agent: CreatureAgent, state) => {
        await wakeOnX(agent, x, playing());
        const real = Date.now();
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        x.answerNext(429, { title: "Too Many Requests" });
        await read(agent, real);
        const during = { ...loadX(state.storage.sql) };
        await read(agent, real + MENTIONS_EVERY_MS);

        return { during, taken: mentionsIn(state.storage.sql) };
      }
    );

    const said = warned.mock.calls.map(([line]) => String(line));
    warned.mockRestore();
    const why = "X answered 429: Too Many Requests";

    expect(result.during).toMatchObject({
      account: { handle: "bigfish_world" },
      sinceId: null,
      trouble: { why },
    });
    expect(result.taken).toMatchObject([{ id: "5001", status: "new" }]);
    expect(said).toStrictEqual([
      `What was written to Bigfish on X could not be read: ${why}`,
    ]);
  });

  it("is put back to be looked at when a restart cut the look short", async () => {
    const x = pretendX();

    const statuses = await runInDurableObject(
      env.CreatureAgent.getByName("mention-cut-short"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await wakeOnX(agent, x, playing());
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        await read(agent, Date.now());
        // As if the server had stopped while the judge was looking.
        sql.exec("UPDATE x_mentions SET status = 'judging'");
        await agent.onStart();
        const put = mentionsIn(sql).map((row) => row.status);
        await look(agent, Date.now());

        return [...put, ...mentionsIn(sql).map((row) => row.status)];
      }
    );

    expect(statuses).toStrictEqual(["new", "waiting"]);
  });
});

describe("what was written to Bigfish on X before it was signed in", () => {
  it("is read when an admin asks, taken in as anything is, and leaves the usual reading where it was", async () => {
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("look-back"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await wakeOnX(agent, x, playing());
        const real = Date.now();
        const early = { at: real - 5 * REAL_HOUR_MS, from: SAM, id: "4001" };
        const before = { at: real - 2 * REAL_HOUR_MS, from: MO, id: "4002" };
        x.write({ ...early, text: "@bigfish_world is anyone there?" });
        x.write({ ...before, answers: PIKKU, text: "@bigfish_world hello!" });
        x.write({ from: SAM, id: "5001", text: "@bigfish_world good morning" });
        await read(agent, real);
        const usual = mentionsIn(sql).map((taken) => taken.id);
        const agreed = agent.lookBackOnX(3);
        // It does not wait out the quarter of an hour.
        const back = await read(agent, real + 1);
        const kept = { ...loadX(sql) };
        x.write({ from: MO, id: "5002", text: "@bigfish_world still there?" });
        await read(agent, real + 1 + MENTIONS_EVERY_MS);

        return { agreed, back, kept, taken: mentionsIn(sql), usual };
      }
    );

    const since = result.kept.account?.since ?? 0;

    expect(result.usual).toStrictEqual(["5001"]);
    expect(result).toMatchObject({
      agreed: { from: since - 3 * REAL_HOUR_MS, ok: true, until: since },
      back: true,
      kept: { backTo: null, sinceId: "5001" },
    });
    expect(result.taken).toMatchObject([
      { handle: "Mo_2", id: "4002", status: "new", text: "hello!" },
      { id: "5001", status: "new" },
      { id: "5002", status: "new" },
    ]);
    expect(reads(x).map((sent) => Object.keys(sent.query))).toStrictEqual([
      ["expansions", "max_results", "start_time"],
      ["expansions", "max_results", "start_time", "end_time"],
      ["expansions", "max_results", "since_id"],
    ]);
  });

  it("is not read without a sign-in or a whole number of hours, and is tried once", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = pretendX();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("look-back-refused"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await wakeOnX(agent, x, playing());
        const real = Date.now();
        const before = { at: real - REAL_HOUR_MS, from: MO, id: "4002" };
        x.write({ ...before, text: "@bigfish_world hello!" });
        const wrong = [0, 1.5, 169].map((hours) => agent.lookBackOnX(hours));
        // X will not answer the one time it is asked to look back.
        agent.lookBackOnX(3);
        x.answerNext(429, { title: "Too Many Requests" });
        await read(agent, real);
        const tried = loadX(sql).backTo;
        await read(agent, real + MENTIONS_EVERY_MS);
        const taken = mentionsIn(sql);
        // Signing in again begins afresh, and so does signing out.
        agent.lookBackOnX(3);
        await signIn(agent, x);
        const again = loadX(sql).backTo;
        agent.lookBackOnX(3);
        await agent.disconnectX();

        return {
          again,
          gone: loadX(sql).backTo,
          off: agent.lookBackOnX(3),
          taken,
          tried,
          wrong,
        };
      }
    );

    warned.mockRestore();
    const no = { ok: false, why: "hours" };

    expect(result.wrong).toStrictEqual([no, no, no]);
    expect(result.off).toStrictEqual({ ok: false, why: "off" });
    expect([result.tried, result.again, result.gone]).toStrictEqual([
      null,
      null,
      null,
    ]);
    expect(result.taken).toStrictEqual([]);
    expect(reads(x).map((sent) => "end_time" in sent.query)).toStrictEqual([
      true,
      false,
    ]);
  });
});

describe("an answer of Bigfish's on X", () => {
  it("goes to the one who wrote, once, as an answer to their post", async () => {
    const x = pretendX();

    const reply = {
      text: "Hello, Sam. The tide is out.",
      type: "reply",
    } as const;

    const played = playing([
      { ...reply, to: "@Sam" },
      { ...reply, to: "sam" },
    ]);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("answers"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        const morning = await wakeOnX(agent, x, played);
        const real = Date.now();
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        await read(agent, real);
        await look(agent, real);
        await agent.beatAt(morning);
        agent.startPost();
        await agent.whenX();
        agent.tellPosts(morning + 1);
        await agent.beatAt(morning + 5 * MINUTE);

        return {
          news: newsIn(sql),
          sent: postsIn(sql),
          taken: mentionsIn(sql),
        };
      }
    );

    expect(played.results).toStrictEqual([
      { ok: true, summary: "在洼地用手机写东西." },
      { ok: false, reason: "Nothing from @sam is waiting for an answer." },
    ]);
    expect(x.posted).toStrictEqual([
      { answers: "5001", id: "9001", text: reply.text },
    ]);
    expect(result.sent).toMatchObject([
      { handle: "sam", mention: "5001", post: "9001", status: "sent" },
    ]);
    expect(result.taken).toMatchObject([{ id: "5001", status: "answered" }]);
    expect(result.news).toStrictEqual([
      {
        kind: "posted",
        link: "https://x.com/i/status/9001",
        text: `Bigfish answered @sam on X: “${reply.text}”`,
      },
    ]);
  });

  it("is one of a hundred in a day, and leaves the day's posts as they were", async () => {
    const x = pretendX();

    const played = playing([
      { minutes: 1, type: "wait" },
      { text: "Hello, Sam.", to: "sam", type: "reply" },
      { text: "The tide is out.", type: "post" },
    ]);

    await runInDurableObject(
      env.CreatureAgent.getByName("a-hundred-answers"),
      async (agent: CreatureAgent, state) => {
        const morning = await wakeOnX(agent, x, played);
        const real = Date.now();
        x.write({ from: SAM, id: "5001", text: "@bigfish_world hello!" });
        await read(agent, real);
        await look(agent, real);
        await agent.beatAt(morning);

        // A hundred answers given already today, to others.
        for (let count = 0; count < REPLIES_PER_DAY; count += 1) {
          state.storage.sql.exec(
            `INSERT INTO x_posts
               (call_id, day, at, real_at, text, mention, handle, status)
             VALUES (?, ?, ?, ?, 'Hello.', ?, 'mo', 'sent')`,
            `earlier-${count}`,
            played.seen[0]?.day ?? 0,
            morning,
            real,
            String(4000 + count)
          );
        }

        await agent.beatAt(morning + 5 * MINUTE);
        await agent.beatAt(morning + 10 * MINUTE);
      }
    );

    expect(played.results.slice(1)).toStrictEqual([
      { ok: false, reason: "You have given all your answers for today." },
      { ok: true, summary: "在洼地用手机写东西." },
    ]);
    expect(played.seen.map((seen) => seen.x?.repliesLeft)).toStrictEqual([
      100, 0, 0,
    ]);
    expect(played.seen[2]?.x?.postsLeft).toBe(3);
  });

  it("is counted with the day's posts on the admin page, for the day it is", async () => {
    const x = pretendX();

    const page = await runInDurableObject(
      env.CreatureAgent.getByName("counted"),
      async (agent: CreatureAgent, state) => {
        await wakeOnX(agent, x, playing());
        const today = agent.readAdmin()?.island.day ?? 0;

        for (const [id, day, mention] of [
          ["a", today, null],
          ["b", today, "5001"],
          ["c", today, "5002"],
          ["d", today + 1, null],
        ] as const) {
          state.storage.sql.exec(
            `INSERT INTO x_posts (call_id, day, at, real_at, text, mention, status)
             VALUES (?, ?, 0, 0, 'Hello.', ?, 'sent')`,
            id,
            day,
            mention
          );
        }

        return agent.readAdmin();
      }
    );

    expect(page?.x).toMatchObject({ posts: 1, replies: 2 });
  });
});

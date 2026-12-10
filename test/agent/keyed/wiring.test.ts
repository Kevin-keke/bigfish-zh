import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { SessionCreateParams } from "openai/resources/beta/agents/sessions/sessions";
import { describe, expect, it, vi } from "vitest";

import type {
  CreatureAgent,
  Offer,
} from "../../../src/server/creature-agent.ts";
import {
  loadMemory,
  loadWorld,
  saveMemory,
  saveQuestions,
} from "../../../src/server/db/store.ts";
import {
  CONTAINER_DOLLARS,
  PICTURE_PATH,
} from "../../../src/server/jobs/maker.ts";
import { emptyMemory } from "../../../src/server/memory/memory.ts";
import { emptyQuestions } from "../../../src/server/memory/questions.ts";
import {
  PRICES,
  WEB_SEARCH_DOLLARS,
  costOf,
} from "../../../src/server/mind/cost.ts";
import type { Observation } from "../../../src/server/mind/observation.ts";
import type { Action } from "../../../src/world/actions.ts";
import {
  DAY_MS,
  MINUTE,
  SLEEP_MS,
  nextDayAt,
} from "../../../src/world/clock.ts";
import { LETTERBOX_PLACE } from "../../../src/world/gifts.ts";
import type { Answer, Asked } from "../../fake-agents-api.ts";
import { clientWith } from "../../fake-agents-api.ts";
import { tinyJpeg } from "../../server/fixtures/tiny-jpeg.ts";
import { tinyPng } from "../../server/fixtures/tiny-png.ts";
import { pretendChecks, pretendOpenAi, scripted } from "./pretend.ts";

/**
 * A world that takes itself to have a key builds what talks to OpenAI: a
 * client, the mind's session, the checks on what is shown, and each job
 * beside the mind. These tests are of that building. Every world here is
 * given a pretend API to talk to, but for the last, which shows what
 * becomes of one that is not.
 */

/** The key the tests' configuration sets, which is not one. */
const KEY = "not-a-key-the-tests-made-it-up";

/** The models the tests' configuration puts the mind and each job on. */
const MODELS = {
  judge: "gpt-6.2-sol",
  maker: "gpt-6-sol",
  mind: "gpt-6-luna",
  reader: "gpt-6.2-astra",
  sleep: "gpt-6.1-terra",
};

/** Longer than the walk from anywhere to anywhere. */
const WALK_MS = 5 * MINUTE;

/** From a morning to the last of its day's sleeps, when the day is gone over. */
const LAST_SLEEP_MS = DAY_MS - SLEEP_MS;

/**
 * What something is on record as having cost. It is a type and not an
 * interface so that it can be what a row of the database is read as.
 */
// oxlint-disable-next-line typescript/consistent-type-definitions -- a row read from SQL has to be a type.
type Cost = {
  model: string | null;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  dollars: number;
};

type Costed = "gifts" | "makes" | "reads" | "sleeps" | "turns";

/** What each row of a table says it cost, oldest first. */
const costsIn = (sql: SqlStorage, table: Costed): Cost[] =>
  sql
    .exec<Cost>(
      `SELECT model, input_tokens, cached_tokens, output_tokens, dollars
       FROM ${table} ORDER BY rowid`
    )
    .toArray();

/**
 * What the tokens on record come to at a model's price, with anything that
 * is charged for besides tokens. It is worked out from the price list, so a
 * job that was priced as another model's would not match it.
 */
const priced = (cost: Cost | undefined, model: string, besides = 0): number => {
  const price = PRICES.get(model);

  if (cost === undefined || price === undefined) {
    throw new Error(`Nothing on record can be priced as ${model}.`);
  }

  return (
    costOf(
      {
        cached: cost.cached_tokens,
        input: cost.input_tokens,
        output: cost.output_tokens,
        reasoning: 0,
      },
      price
    ) + besides
  );
};

/** A pretend Bigfish who walks to the patch and says which turn it is. */
const toThePatch = (asked: Asked): Answer => ({
  text: JSON.stringify({
    do: { action: "go_to", place: "patch" },
    thought: `Thought ${asked.turn + 1}.`,
  }),
});

describe("the mind of a world with a key", () => {
  it("takes its turns in a session of this world's, on the mind's model", async () => {
    const pretend = pretendOpenAi(toThePatch);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("minded"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useClient(pretend.client);
        await agent.beatAt(nextDayAt(Date.now()));

        return {
          admin: agent.readAdmin(),
          seed: loadWorld(state.storage.sql)?.seed,
          shown: agent.state,
        };
      }
    );

    const [id] = pretend.api.created.keys();
    const [request] = pretend.api.created.values();

    expect(request).toMatchObject({
      agent: { model: MODELS.mind },
      metadata: { purpose: "pikku-mind", world: String(result.seed) },
    });
    // What the mind keeps of its session is kept in the world's own store.
    expect(result.admin).toMatchObject({
      loop: { standIn: false, turns: 1 },
      models: MODELS,
      sessions: { mind: { day: 2, id, stale: false } },
    });
    // What it thought was checked before anyone was shown it.
    expect(pretend.checks.words).toStrictEqual(["Thought 1."]);
    expect(result.shown).toMatchObject({
      creature: { activity: { kind: "walking" } },
      thought: "Thought 1.",
    });
  });

  it("is told who Bigfish has become in the instructions its session begins with", async () => {
    const pretend = pretendOpenAi(toThePatch);

    await runInDurableObject(
      env.CreatureAgent.getByName("grown"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useClient(pretend.client);
        saveMemory(sql, {
          ...emptyMemory(),
          made: 2,
          skills: [{ id: "s1", madeOn: 1, text: "Push the Cafe door low." }],
          traits: [
            {
              id: "t1",
              madeOn: 1,
              text: "You have grown fond of early starts.",
            },
          ],
        });
        saveQuestions(sql, {
          ...emptyQuestions(),
          made: 1,
          questions: [
            {
              against: 0,
              askedOn: 1,
              borne: 2,
              days: 6,
              deeds: 1,
              id: "q1",
              lastOn: 1,
              stage: "settled",
              text: "Why does the tide go out?",
              view: "The moon pulls it.",
              viewOn: 1,
            },
          ],
        });
        await agent.beatAt(nextDayAt(Date.now()));
      }
    );

    const [request] = pretend.api.created.values();
    const instructions = request?.agent?.instructions ?? "";

    expect(instructions).toContain("You are Bigfish, a big fat fish.");
    expect(instructions).toContain("You have grown fond of early starts.");
    expect(instructions).toContain("Push the Cafe door low.");
    // A settled view is told with the question it is a view on.
    expect(instructions).toContain(
      "Why does the tide go out? The moon pulls it."
    );
  });

  it("finds out what a turn cost during the next, at the price of its own model", async () => {
    const pretend = pretendOpenAi(toThePatch);

    const costs = await runInDurableObject(
      env.CreatureAgent.getByName("paying"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useClient(pretend.client);
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        await agent.beatAt(morning + WALK_MS);

        return costsIn(state.storage.sql, "turns");
      }
    );

    const [first, second] = costs;

    expect(costs).toHaveLength(2);
    expect(first).toMatchObject({
      input_tokens: 3000,
      model: MODELS.mind,
      output_tokens: 40,
    });
    expect(first?.dollars).toBeCloseTo(priced(first, MODELS.mind), 9);
    // The second turn's cost is not known until there is a third.
    expect(second).toMatchObject({ dollars: 0, input_tokens: 0 });
    // Both turns were taken in the one session.
    expect(pretend.api.created.size).toBe(1);
  });
});

/** A mind that stays at home, where the letterbox is. */
const homebody = (observation: Observation): Action =>
  observation.place === LETTERBOX_PLACE
    ? { minutes: 1, type: "wait" }
    : { place: LETTERBOX_PLACE, type: "go_to" };

const A_PICTURE: Offer = {
  cookie: null,
  from: null,
  kind: "picture",
  name: "Sam",
  note: null,
  picture: tinyJpeg(),
};

const aNote = (note: string): Offer => ({
  cookie: null,
  from: null,
  kind: "note",
  name: "Sam",
  note,
  picture: null,
});

/** A pretend judge that keeps whatever it is shown. */
const keeping = (): Answer => ({
  text: JSON.stringify({
    caption: "A heron on a post.",
    fit: true,
    food: false,
    keep: true,
  }),
});

const JPEG_URL = /^data:image\/jpeg;base64,/u;

/** Has Bigfish wake at home and look at the first thing in the letterbox. */
const openPost = async (agent: CreatureAgent): Promise<boolean> => {
  const morning = nextDayAt(Date.now());
  await agent.beatAt(morning);
  const started = agent.startJudging(morning + MINUTE);
  await agent.whenJudged();

  return started;
};

describe("a gift left in a world with a key", () => {
  it("is checked, then looked at by a session on the judge's model", async () => {
    const pretend = pretendOpenAi(keeping);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("letterbox"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useClient(pretend.client);
        agent.useMind(scripted(homebody));
        const left = await agent.leaveGift(A_PICTURE);
        const started = await openPost(agent);

        return {
          costs: costsIn(sql, "gifts"),
          gifts: sql
            .exec("SELECT status, outcome, caption FROM gifts")
            .toArray(),
          left: left.answer.ok,
          seed: loadWorld(sql)?.seed,
          started,
        };
      }
    );

    const [request] = pretend.api.created.values();
    const [cost] = result.costs;

    // The name and the picture were both checked before anything was kept.
    expect(pretend.checks).toMatchObject({
      pictures: [expect.stringMatching(JPEG_URL)],
      words: ["Sam"],
    });
    expect({ asked: pretend.asked, request }).toMatchObject({
      asked: [{ hasImage: true, model: MODELS.judge }],
      request: {
        agent: { model: MODELS.judge },
        metadata: { purpose: "pikku-judge", world: String(result.seed) },
      },
    });
    expect(result.gifts).toStrictEqual([
      { caption: "A heron on a post.", outcome: "kept", status: "judged" },
    ]);
    expect(cost?.dollars).toBeCloseTo(priced(cost, MODELS.judge), 9);
    // The session is cleared away once it has answered.
    expect({ ...result, open: pretend.api.open() }).toMatchObject({
      left: true,
      open: [],
      started: true,
    });
  });

  it("is turned away if the check flags it, before any model is asked", async () => {
    const pretend = pretendOpenAi(keeping);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("guarded"),
      async (agent: CreatureAgent) => {
        await agent.onStart();
        agent.useClient(pretend.client);
        agent.useMind(scripted(homebody));
        const left = await agent.leaveGift(aNote("Something foul."));
        // What an admin makes happen is shown too, so it has the same check.
        const happened = await agent.placeEvent("A foul smell came in.");

        return { answer: left.answer, happened, waiting: agent.readGifts() };
      }
    );

    expect(result).toMatchObject({
      answer: { ok: false, why: "unfit" },
      happened: { ok: false, why: "unfit" },
      waiting: { waiting: 0 },
    });
    expect(pretend.checks.words).toStrictEqual([
      "Sam\nSomething foul.",
      "A foul smell came in.",
    ]);
    expect(pretend.api.created.size).toBe(0);
  });

  it("is still judged when its session cannot be cleared away, which is put in the logs", async () => {
    const pretend = pretendOpenAi(keeping);

    // The same pretend API, but for a session that will not be deleted.
    const untidy = clientWith(
      {
        ...pretend.api.client.beta.agents.sessions,
        delete: () => Promise.reject(new Error("It would not go.")),
      },
      pretend.checks.moderations
    );

    const logged = vi.spyOn(console, "warn");

    const gifts = await runInDurableObject(
      env.CreatureAgent.getByName("untidy"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        agent.useClient(untidy);
        agent.useMind(scripted(homebody));
        await agent.leaveGift(aNote("Hello from the mainland!"));
        await openPost(agent);

        return state.storage.sql
          .exec("SELECT status, outcome FROM gifts")
          .toArray();
      }
    );

    const lines = logged.mock.calls.map(([line]) => String(line));
    logged.mockRestore();

    expect(lines).toContain(
      "Could not remove session sess_1: Error: It would not go."
    );
    expect(gifts).toStrictEqual([{ outcome: "kept", status: "judged" }]);
  });
});

/** A pretend night's work, which keeps the one memory. */
const dreaming = (): Answer => ({
  text: JSON.stringify({
    memories: [{ revises: null, text: "I stayed in all day." }],
    skills: [],
    trait: null,
  }),
});

describe("a day in a world with a key", () => {
  it("is gone over by a session on the model for sleep", async () => {
    const pretend = pretendOpenAi(dreaming);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("dreamer"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useClient(pretend.client);
        agent.useMind(scripted(homebody, "I shall stay in today."));
        const bedtime = nextDayAt(Date.now()) + LAST_SLEEP_MS;
        await agent.beatAt(bedtime - LAST_SLEEP_MS);
        await agent.beatAt(bedtime);
        await agent.beatAt(bedtime + WALK_MS);
        const started = agent.startSleep(bedtime + WALK_MS + 1000);
        await agent.whenRested();

        return {
          costs: costsIn(sql, "sleeps"),
          kept: loadMemory(sql).memories.map((memory) => memory.text),
          seed: loadWorld(sql)?.seed,
          sleeps: sql.exec("SELECT day, status, error FROM sleeps").toArray(),
          started,
        };
      }
    );

    const [request] = pretend.api.created.values();
    const [cost] = result.costs;

    expect(request).toMatchObject({
      agent: { model: MODELS.sleep },
      metadata: { purpose: "pikku-sleep", world: String(result.seed) },
    });
    // The day's diary is what the model is given to go over.
    expect(pretend.api.messages[0]).toContain("I shall stay in today.");
    expect(result).toMatchObject({
      kept: ["I stayed in all day."],
      sleeps: [{ day: 2, error: null, status: "done" }],
      started: true,
    });
    expect(cost?.dollars).toBeCloseTo(priced(cost, MODELS.sleep), 9);
    expect(pretend.api.open()).toStrictEqual([]);
  });
});

/** A mind that walks to the Cafe and looks something up there. */
const bookish = (observation: Observation): Action =>
  observation.place === "cafe"
    ? { topic: "why the tide goes out", type: "browse" }
    : { place: "cafe", type: "go_to" };

/** A pretend look on the web, which finds a page. */
const searching = (): Answer => ({
  search: true,
  text: JSON.stringify({
    subjects: ["tide pools", "crabs"],
    summary: "Tide pools fill when the sea goes out.",
    title: "What lives in a tide pool",
    url: "https://www.example.org/tide-pools",
  }),
});

describe("something looked up in a world with a key", () => {
  it("is looked up by a session on the reader's model, which may search the web", async () => {
    const pretend = pretendOpenAi(searching);

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("reader"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useClient(pretend.client);
        agent.useMind(scripted(bookish));
        const there = nextDayAt(Date.now()) + WALK_MS;
        await agent.beatAt(there - WALK_MS);
        await agent.beatAt(there);
        const started = agent.startRead();
        await agent.whenRead();

        return {
          costs: costsIn(sql, "reads"),
          reads: sql.exec("SELECT status, site, title FROM reads").toArray(),
          seed: loadWorld(sql)?.seed,
          started,
        };
      }
    );

    const [request] = pretend.api.created.values();
    const [cost] = result.costs;

    expect(request).toMatchObject({
      agent: {
        model: MODELS.reader,
        tools: [{ type: "web_search" }, { enabled: false }],
      },
      metadata: { purpose: "pikku-reader", world: String(result.seed) },
    });
    expect(pretend.api.messages).toStrictEqual([
      "Bigfish wants to know about: why the tide goes out",
    ]);
    expect(result).toMatchObject({
      reads: [
        {
          site: "example.org",
          status: "done",
          title: "What lives in a tide pool",
        },
      ],
      started: true,
    });
    // The search is charged for on top of the tokens.
    expect(cost?.dollars).toBeCloseTo(
      priced(cost, MODELS.reader, WEB_SEARCH_DOLLARS),
      9
    );
    expect(pretend.api.open()).toStrictEqual([]);
  });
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

const listed = <Item>(items: readonly Item[]): AsyncIterable<Item> => ({
  async *[Symbol.asyncIterator]() {
    yield* items;
  },
});

const KITE = JSON.stringify({
  made: true,
  shows: "A kite of green leaves on a string.",
  title: "Leaf Kite",
});

/**
 * A pretend Agents API for making things, which the other pretend one does
 * not do. It has the one session, which has made a kite by the time it is
 * looked in on, and saved a picture of it.
 */
const pretendWorkshop = () => {
  const checks = pretendChecks();
  const created: SessionCreateParams[] = [];
  const deleted: string[] = [];

  const sessions = {
    artifacts: {
      content: () => Promise.resolve(new Response(tinyPng())),
      list: () => listed([{ id: "0", path: PICTURE_PATH, size_bytes: 456 }]),
    },
    create: (params: SessionCreateParams) => {
      created.push(params);

      return Promise.resolve({ id: "sess_1", status: "in_progress" });
    },
    delete: (id: string) => {
      deleted.push(id);

      return Promise.resolve({ deleted: true, id });
    },
    events: { create: () => Promise.resolve({}) },
    items: {
      list: () =>
        listed([
          {
            content: [{ text: KITE, type: "output_text" }],
            role: "assistant",
            type: "message",
          },
        ]),
    },
    list: () => listed([]),
    retrieve: (id: string) =>
      Promise.resolve({ error: null, id, status: "idle" }),
    turns: {
      list: () =>
        listed([
          {
            status: "completed",
            usage: {
              input_tokens: 50_000,
              input_tokens_details: { cached_tokens: 0 },
              output_tokens: 2000,
              output_tokens_details: { reasoning_tokens: 0 },
            },
          },
        ]),
    },
  };

  return {
    checks,
    client: clientWith(sessions, checks.moderations),
    created,
    deleted,
  };
};

const PNG_URL = /^data:image\/png;base64,/u;

/** A real moment, and how long after one look at a make the next may be. */
const REAL = 1_800_000_000_000;
const LATER = 6000;

describe("something made in a world with a key", () => {
  it("is made by a session on the maker's model, with a small computer of its own", async () => {
    const workshop = pretendWorkshop();

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("workshop"),
      async (agent: CreatureAgent, state) => {
        const { sql } = state.storage;
        await agent.onStart();
        agent.useClient(workshop.client);
        agent.useMind(scripted(towardsKite));
        const morning = nextDayAt(Date.now());
        await agent.beatAt(morning);
        await agent.beatAt(morning + WALK_MS);
        agent.tendMake(REAL);
        await agent.whenMade();
        const making = agent.readAdmin()?.sessions.making;
        agent.tendMake(REAL + LATER);
        await agent.whenMade();
        const stored = await env.PICTURES.head("made/1.png");

        return {
          costs: costsIn(sql, "makes"),
          makes: sql.exec("SELECT status, title, picture FROM makes").toArray(),
          making,
          seed: loadWorld(sql)?.seed,
          stored: stored?.httpMetadata?.contentType,
        };
      }
    );

    const [cost] = result.costs;

    expect(workshop.created).toMatchObject([
      {
        agent: { model: MODELS.maker },
        environment: { network: { access: "disabled" }, type: "openai_hosted" },
        input: "Bigfish wants to make: a kite out of leaves",
        metadata: { purpose: "pikku-maker", world: String(result.seed) },
      },
    ]);
    // While it is being made, the admin page says which session is at it.
    expect(result.making).toStrictEqual({
      id: "sess_1",
      what: "a kite out of leaves",
    });
    expect(result.makes).toStrictEqual([
      { picture: "made/1.png", status: "done", title: "Leaf Kite" },
    ]);
    // The small computer is charged for on top of the tokens.
    expect(cost?.dollars).toBeCloseTo(
      priced(cost, MODELS.maker, CONTAINER_DOLLARS),
      9
    );
    // The picture was checked as a visitor's is before it was kept, and the
    // session was cleared away once what it made had been read.
    expect({
      checked: workshop.checks.pictures,
      deleted: workshop.deleted,
      stored: result.stored,
    }).toStrictEqual({
      checked: [expect.stringMatching(PNG_URL)],
      deleted: ["sess_1"],
      stored: "image/png",
    });
  });
});

/** An address that is nowhere, whether or not the network can be reached. */
const NOWHERE = "https://api.openai.invalid/v1/models";

describe("a world with a key and no pretend API", () => {
  it("is refused the network, so it takes nothing in and spends nothing", async () => {
    const refused = await fetch(NOWHERE);
    const said = await refused.text();

    // What follows asks OpenAI's own address, so it is not gone on with
    // unless asking is sure to be refused.
    if (refused.status !== 403) {
      throw new Error("The tests' Worker is not refused the network.");
    }

    const result = await runInDurableObject(
      env.CreatureAgent.getByName("unswapped"),
      async (agent: CreatureAgent, state) => {
        await agent.onStart();
        // The check on words is asked for with the client the world built
        // for itself, and a check that cannot be made is a fail.
        const left = await agent.leaveGift(aNote("Hello from the mainland!"));

        return {
          answer: left.answer,
          gifts: state.storage.sql
            .exec("SELECT status, outcome FROM gifts")
            .toArray(),
          open: agent.readGifts()?.open,
        };
      }
    );

    expect(env.OPENAI_API_KEY).toBe(KEY);
    expect(said).toBe(`The tests may not reach the network: ${NOWHERE}`);
    expect(result).toStrictEqual({
      answer: { ok: false, why: "unfit" },
      gifts: [{ outcome: "unfit", status: "judged" }],
      open: true,
    });
  });
});

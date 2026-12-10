import { describe, expect, it } from "bun:test";

import type { Thought } from "../../src/server/diary.ts";
import {
  SLEEP_INSTRUCTIONS,
  composeDay,
  createSleeper,
  describeMemory,
  describeNight,
  describeQuestions,
  fitOnly,
  parseProposal,
} from "../../src/server/jobs/sleep.ts";
import type { MemoryState } from "../../src/server/memory/memory.ts";
import { emptyMemory } from "../../src/server/memory/memory.ts";
import { emptyQuestions } from "../../src/server/memory/questions.ts";
import { DAY_MS, MINUTE, dayStartAt } from "../../src/world/clock.ts";
import { describeMood } from "../../src/world/describe.ts";
import type { WorldEvent } from "../../src/world/world.ts";
import type { Answer } from "../fake-agents-api.ts";
import { createFakeApi } from "../fake-agents-api.ts";
import { failureOf } from "./failure.ts";

/** A morning, as Bigfish wakes. */
const START = dayStartAt(200 * DAY_MS);
const PRICE = { cached: 0.05, input: 1, output: 5 };

/** The word for the mood these thoughts are given unless they say otherwise. */
const USUAL = describeMood(0.6).toLowerCase();

const thought = (minutes: number, rest: Partial<Thought>): Thought => ({
  accepted: 1,
  action: "use_place",
  at: START + minutes * MINUTE,
  day: 3,
  energy: 0.2,
  heartbeat: minutes,
  mood: 0.6,
  place: "patch",
  text: "A good nibble.",
  ...rest,
});

const happened = (minutes: number, text: string): WorldEvent => ({
  at: START + minutes * MINUTE,
  kind: "arrived",
  text,
});

const held: MemoryState = {
  ...emptyMemory(),
  memories: [
    {
      id: "m1",
      madeOn: 1,
      recalls: 3,
      strength: 0.7,
      text: "The ferry was late.",
      tier: "long",
      touchedOn: 2,
    },
  ],
  skills: [{ id: "s2", madeOn: 2, text: "A nap only works when I am tired." }],
};

describe("the diary of a day", () => {
  it("puts what happened and what Bigfish thought in order", () => {
    const diary = composeDay(
      [thought(2, {}), thought(10, { place: "soak", text: "Thirsty work." })],
      [
        happened(5, "Bigfish arrived at the Soak."),
        happened(2, "Bigfish 醒了过来。"),
      ]
    );

    expect(diary.split("\n")).toStrictEqual([
      "6:02 am: Bigfish 醒了过来。",
      `6:02 am, at 绿荫地, feeling ${USUAL}: "A good nibble." Did: use_place.`,
      "6:05 am: Bigfish arrived at the Soak.",
      '6:10 am, at 水塘: "Thirsty work." Did: use_place.',
    ]);
  });

  it("says how Bigfish felt whenever that changed", () => {
    const diary = composeDay(
      [
        thought(1, {}),
        thought(2, { mood: -0.6, text: "Nothing is going right." }),
        thought(3, { mood: -0.6, text: "Still nothing." }),
      ],
      []
    );

    const feelings = diary
      .split("\n")
      .map((line) => /feeling (?<word>[^:]+):/u.exec(line)?.groups?.word);

    expect(feelings[0]).toBe(USUAL);
    expect(feelings[1]).toBe(describeMood(-0.6).toLowerCase());
    expect(feelings[1]).not.toBe(USUAL);
    expect(feelings[2]).toBeUndefined();
  });

  it("says when something Bigfish tried did not work, or nothing was tried", () => {
    const diary = composeDay(
      [
        thought(1, { accepted: 0, action: "go_to cove" }),
        thought(2, { accepted: null, action: null }),
      ],
      []
    );

    expect(diary).toContain("Tried: go_to cove, which did not work.");
    expect(diary.split("\n")[1]?.endsWith('"A good nibble."')).toBeTruthy();
  });
});

describe("what the sleeping model is shown", () => {
  it("lists what Bigfish remembers, each line with its ID", () => {
    expect(describeMemory(held)).toBe(
      [
        "What Bigfish remembers:\n- m1 (lasting): The ferry was late.",
        "What Bigfish has worked out:\n- s2: A nap only works when I am tired.",
        "How Bigfish has changed:\nNothing yet.",
      ].join("\n\n")
    );
  });

  it("lists how Bigfish has changed, and tells a recent memory from a lasting one", () => {
    const changed: MemoryState = {
      ...held,
      memories: [
        ...held.memories,
        {
          id: "m4",
          madeOn: 3,
          recalls: 0,
          strength: 0.5,
          text: "It rained all morning.",
          tier: "short",
          touchedOn: 3,
        },
      ],
      traits: [
        { id: "t3", madeOn: 2, text: "You have grown fond of rainy mornings." },
      ],
    };

    expect(describeMemory(changed)).toBe(
      [
        "What Bigfish remembers:\n- m1 (lasting): The ferry was late.\n- m4 (recent): It rained all morning.",
        "What Bigfish has worked out:\n- s2: A nap only works when I am tired.",
        "How Bigfish has changed:\n- t3: You have grown fond of rainy mornings.",
      ].join("\n\n")
    );
  });

  it("is who Bigfish is, then memory, then the day", () => {
    const text = describeNight({
      day: 3,
      diary: "6:00 am: Bigfish woke up.",
      memory: held,
    });

    expect(
      text.startsWith("Who Bigfish is, as Bigfish is told it:\nYou are Bigfish")
    ).toBeTruthy();
    expect(
      text.endsWith("The diary of day 3:\n6:00 am: Bigfish woke up.")
    ).toBeTruthy();
    expect(text.indexOf("What Bigfish remembers")).toBeGreaterThan(0);
  });
});

describe("the sleeping model's answer", () => {
  it("is read into what it proposes", () => {
    const answer = JSON.stringify({
      memories: [
        { revises: null, text: "It rained all morning." },
        { revises: "m1", text: "The ferry is often late." },
      ],
      skills: [{ revises: null, text: "The Soak is close to home." }],
      trait: null,
    });

    expect(parseProposal(answer)).toStrictEqual({
      ok: true,
      value: {
        memories: [
          { revises: null, text: "It rained all morning." },
          { revises: "m1", text: "The ferry is often late." },
        ],
        musing: { asked: [], returned: [] },
        skills: [{ revises: null, text: "The Soak is close to home." }],
        subjects: [],
        trait: null,
      },
    });
  });

  it("is read for the subjects of the day, as words and nothing else", () => {
    const read = parseProposal(
      JSON.stringify({ memories: [], subjects: ["tide pools", 7, "kites"] })
    );

    expect(read.ok && read.value.subjects).toStrictEqual([
      "tide pools",
      "kites",
    ]);
  });

  it("is read for what Bigfish wondered about, and for nothing it does not say", () => {
    const answer = JSON.stringify({
      memories: [],
      questions: {
        asked: ["Where does the ferry go at night?", 7],
        returned: [
          { bears: "out", did: true, id: "q1", view: "It sleeps too." },
          { bears: "sideways", did: "yes", id: "q2", view: null },
          { bears: "against", did: false, view: "No id." },
        ],
      },
      skills: [],
      trait: null,
    });

    const read = parseProposal(answer);

    expect(read.ok && read.value.musing).toStrictEqual({
      asked: ["Where does the ferry go at night?"],
      returned: [
        { bears: "out", did: true, id: "q1", view: "It sleeps too." },
        { bears: null, did: false, id: "q2", view: null },
      ],
    });
  });

  it("is taken as proposing nothing where a part of it is missing or wrong", () => {
    expect(
      parseProposal('{"memories":[{"text":7},"x"],"trait":3}')
    ).toStrictEqual({
      ok: true,
      value: {
        memories: [],
        musing: { asked: [], returned: [] },
        skills: [],
        subjects: [],
        trait: null,
      },
    });
  });

  it("is refused if it is not an object at all", () => {
    expect(parseProposal("Sweet dreams.")).toStrictEqual({
      ok: false,
      reason: "The answer was not a JSON object.",
    });
  });
});

describe("checking what was proposed", () => {
  const proposal = {
    memories: [
      { revises: null, text: "It rained all morning." },
      { revises: null, text: "Something foul." },
    ],
    skills: [{ revises: null, text: "Something foul to do." }],
    trait: "You like rain.",
  };

  it("drops the lines that are not fit to keep, and none of the others", async () => {
    const fit = await fitOnly(proposal, (text) =>
      Promise.resolve(!text.includes("foul"))
    );

    expect(fit.proposal).toStrictEqual({
      memories: [{ revises: null, text: "It rained all morning." }],
      musing: { asked: [], returned: [] },
      skills: [],
      subjects: [],
      trait: "You like rain.",
    });
    expect(fit.unfit.map((verdict) => verdict.kind)).toStrictEqual([
      "memory",
      "skill",
    ]);
  });

  it("does not keep the words of a line that failed", async () => {
    const fit = await fitOnly(proposal, () => Promise.resolve(false));

    expect(fit.proposal).toStrictEqual({
      memories: [],
      musing: { asked: [], returned: [] },
      skills: [],
      subjects: [],
      trait: null,
    });
    expect(fit.unfit.map((verdict) => verdict.text)).toStrictEqual([
      "",
      "",
      "",
      "",
    ]);
  });
});

describe("checking what Bigfish wondered about", () => {
  const wondering = {
    memories: [],
    musing: {
      asked: ["Why is the sea salty?", "Something foul?"],
      returned: [
        { bears: "out" as const, did: true, id: "q1", view: "A foul view." },
        { bears: null, did: false, id: "q2", view: "The tide brings it." },
      ],
    },
    skills: [],
    trait: null,
  };

  it("drops a question that is not fit to show, and a view with it", async () => {
    const fit = await fitOnly(wondering, (text) =>
      Promise.resolve(!text.toLowerCase().includes("foul"))
    );

    expect(fit.proposal.musing).toStrictEqual({
      asked: ["Why is the sea salty?"],
      returned: [
        { bears: null, did: true, id: "q1", view: null },
        { bears: null, did: false, id: "q2", view: "The tide brings it." },
      ],
    });
  });
});

describe("checking the subjects of the day", () => {
  it("drops one that is not fit to show", async () => {
    const fit = await fitOnly(
      { memories: [], skills: [], subjects: ["tides", "foul"], trait: null },
      (text) => Promise.resolve(!text.includes("foul"))
    );

    expect(fit.proposal.subjects).toStrictEqual(["tides"]);
  });
});

describe("what the sleeping model is shown of Bigfish's wondering", () => {
  it("lists each question with its id, how far along it is and any view", () => {
    const text = describeQuestions({
      ...emptyQuestions(),
      questions: [
        {
          against: 0,
          askedOn: 2,
          borne: 1,
          days: 4,
          deeds: 1,
          id: "q1",
          lastOn: 6,
          stage: "leaning",
          text: "Where does the ferry go at night?",
          view: "It ties up somewhere and sleeps.",
          viewOn: 5,
        },
      ],
    });

    expect(text).toBe(
      "What Bigfish has wondered:\n- q1 (has a view): Where does the ferry go at night? Bigfish's view: It ties up somewhere and sleeps."
    );
    expect(describeQuestions(emptyQuestions())).toBe(
      "What Bigfish has wondered:\nNothing yet."
    );
  });
});

const night = { day: 3, diary: "6:00 am: Bigfish woke up.", memory: held };

const setUp = (respond: () => Answer) => {
  const api = createFakeApi({ respond, usageAfterReads: 1 });
  const lines: string[] = [];

  const sleeper = createSleeper({
    client: api.client,
    effort: "low",
    log: (line) => {
      lines.push(line);
    },
    model: "gpt-6.1-terra",
    price: PRICE,
    world: "world-1",
  });

  return { api, lines, sleeper };
};

const dreaming = (): Answer => ({
  text: JSON.stringify({
    memories: [{ revises: null, text: "It rained all morning." }],
    skills: [],
    trait: null,
  }),
});

describe("going over a night with a model", () => {
  it("asks once, in a session of its own with a limit on what it may spend", async () => {
    const { api, sleeper } = setUp(dreaming);
    await sleeper(night);
    const [params] = api.created.values();

    expect(api.created.size).toBe(1);
    expect(params).toMatchObject({
      agent: {
        instructions: SLEEP_INSTRUCTIONS,
        model: "gpt-6.1-terra",
        text: { format: { type: "json_schema" } },
      },
      metadata: { purpose: "pikku-sleep", world: "world-1" },
      spend_control: { limit: 50 },
    });
    expect(api.messages[0]).toBe(describeNight(night));
  });

  it("gives what was proposed and what asking cost, and removes the session", async () => {
    const { api, sleeper } = setUp(dreaming);
    const slept = await sleeper(night);

    expect(slept.proposal.memories).toStrictEqual([
      { revises: null, text: "It rained all morning." },
    ]);
    expect(slept.spend).toMatchObject({ model: "gpt-6.1-terra" });
    expect(slept.spend?.dollars).toBeGreaterThan(0);
    expect(api.deleted).toStrictEqual(["sess_1"]);
    expect(api.open()).toStrictEqual([]);
  });

  it("fails, and still removes the session, if the answer cannot be read", async () => {
    const { api, sleeper } = setUp(() => ({ text: "Sweet dreams." }));
    const failure = await failureOf(sleeper(night));

    expect(failure.message).toBe("The answer was not a JSON object.");
    expect(failure.spend?.dollars).toBeGreaterThan(0);
    expect(api.open()).toStrictEqual([]);
  });

  it("clears away a session that an earlier night left behind", async () => {
    let longAgo = true;

    const api = createFakeApi({
      createdAt: () => (longAgo ? 0 : Date.now() / 1000),
      respond: dreaming,
      usageAfterReads: 1,
    });

    const leftBy = async (purpose: string): Promise<void> => {
      const events = await api.client.beta.agents.sessions.create({
        agent: { model: "gpt-6.1-terra" },
        environment: { type: "none" },
        input: "Hello.",
        metadata: { purpose, world: "world-1" },
        stream: true,
      });

      for await (const event of events) {
        if (event.type === "agent.session.idle") {
          break;
        }
      }
    };

    await leftBy("pikku-sleep");
    await leftBy("pikku-mind");
    longAgo = false;

    const sleeper = createSleeper({
      client: api.client,
      effort: "low",
      log: () => {
        // Nothing is expected to be said.
      },
      model: "gpt-6.1-terra",
      price: PRICE,
      world: "world-1",
    });

    await sleeper(night);

    // The mind's own session is not this job's to remove.
    expect(api.deleted.toSorted()).toStrictEqual(["sess_1", "sess_3"]);
    expect(api.open()).toStrictEqual(["sess_2"]);
  });

  it("fails if the model's turn does", async () => {
    const { api, sleeper } = setUp(() => ({ fail: "server_error", text: "" }));

    await expect(sleeper(night)).rejects.toThrow("server_error");
    expect(api.open()).toStrictEqual([]);
  });

  it("still gives what was proposed when what asking cost cannot be found out", async () => {
    const { api, sleeper } = setUp(dreaming);

    // The turn cannot be read back, as with no network.
    Object.assign(api.client.beta.agents.sessions.turns, {
      retrieve: () => Promise.reject(new Error("No route.")),
    });

    const slept = await sleeper(night);

    expect(slept.proposal.memories).toStrictEqual([
      { revises: null, text: "It rained all morning." },
    ]);
    expect(slept.spend).toBeNull();
    expect(api.open()).toStrictEqual([]);
  });
});

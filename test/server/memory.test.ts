import { describe, expect, it } from "bun:test";

import type {
  Memory,
  MemoryState,
  Proposal,
} from "../../src/server/memory/memory.ts";
import {
  MAX_LENGTH,
  MEMORIES_PER_SLEEP,
  SKILL_SLOTS,
  SLOTS,
  TRAIT_EVERY_DAYS,
  consolidate,
  emptyMemory,
  firmest,
  recall,
  strengthOn,
} from "../../src/server/memory/memory.ts";

const DAY = 100;
const LETTERS = 26;
const FIRST_LETTER = 97;

/** A made-up word for each number, so that memories can share no subject. */
const word = (index: number): string =>
  `q${String.fromCodePoint(FIRST_LETTER + Math.floor(index / LETTERS))}${String.fromCodePoint(FIRST_LETTER + (index % LETTERS))}`;

const memory = (
  id: string,
  text: string,
  rest: Partial<Memory> = {}
): Memory => ({
  id,
  madeOn: DAY,
  recalls: 0,
  strength: 0.5,
  text,
  tier: "short",
  touchedOn: DAY,
  ...rest,
});

const holding = (memories: Memory[]): MemoryState => ({
  ...emptyMemory(),
  made: memories.length,
  memories,
});

/** Memory with every place of one kind taken, on subjects all of their own. */
const full = (tier: "short" | "long", strength: number): Memory[] =>
  Array.from({ length: SLOTS[tier] }, (_unused, index) =>
    memory(`m${index + 1}`, `A ${word(index)} thing.`, { strength, tier })
  );

const proposing = (...texts: string[]): Proposal => ({
  memories: texts.map((text) => ({ revises: null, text })),
  skills: [],
  trait: null,
});

const learning = (text: string, revises: string | null = null): Proposal => ({
  memories: [],
  skills: [{ revises, text }],
  trait: null,
});

const changing = (trait: string): Proposal => ({
  memories: [],
  skills: [],
  trait,
});

const textsOf = (state: MemoryState): string[] =>
  state.memories.map((kept) => kept.text);

describe("how firmly a memory is held", () => {
  it("halves in twelve days for a recent one", () => {
    const recent = memory("m1", "Rain.", { strength: 0.8 });

    expect(strengthOn(recent, DAY)).toBe(0.8);
    expect(strengthOn(recent, DAY + 12)).toBeCloseTo(0.4);
  });

  it("halves in two hundred and forty days for a lasting one", () => {
    const lasting = memory("m1", "Rain.", { strength: 0.8, tier: "long" });

    expect(strengthOn(lasting, DAY + 12)).toBeGreaterThan(0.77);
    expect(strengthOn(lasting, DAY + 240)).toBeCloseTo(0.4);
  });
});

describe("what comes to mind", () => {
  const state = holding([
    memory("m1", "The radio at the Cafe played a song about rain."),
    memory("m2", "Rain makes the leaves at the Leafy Patch taste better."),
    memory("m3", "The ferry was late."),
  ]);

  it("is whatever shares a subject with what is going on, the closest first", () => {
    const { memories } = recall(
      state,
      "You are at patch, eat. Weather: rain.",
      DAY,
      2
    );

    expect(memories.map((found) => found.id)).toStrictEqual(["m2", "m1"]);
  });

  it("is the firmer of two that are as close as each other", () => {
    const tied = holding([
      memory("m1", "The ferry was late.", { strength: 0.4 }),
      memory("m2", "The ferry brought a crate.", { strength: 0.9 }),
    ]);

    const both = recall(tied, "The ferry is in.", DAY, 2);
    const one = recall(tied, "The ferry is in.", DAY, 1);

    expect(both.memories.map((found) => found.id)).toStrictEqual(["m2", "m1"]);
    expect(one.memories.map((found) => found.id)).toStrictEqual(["m2"]);
  });

  it("is nothing when nothing is shared", () => {
    const recalled = recall(state, "You are at cove, paddle.", DAY, 2);

    expect(recalled.memories).toStrictEqual([]);
    expect(recalled.state).toBe(state);
  });

  it("is held more firmly for having come to mind", () => {
    const later = DAY + 12;
    const recalled = recall(state, "The ferry is in.", later, 2);
    const ferry = recalled.state.memories.at(-1);

    expect(ferry?.strength).toBeCloseTo(0.4);
    expect(ferry).toMatchObject({ recalls: 1, touchedOn: later });
  });

  it("does not come to mind twice in a day, but does the day after", () => {
    const once = recall(state, "The ferry is in.", DAY + 1, 2);
    const twice = recall(once.state, "The ferry is in.", DAY + 1, 2);
    const tomorrow = recall(twice.state, "The ferry is in.", DAY + 2, 2);

    expect(once.memories).toHaveLength(1);
    expect(twice.memories).toStrictEqual([]);
    expect(tomorrow.memories).toHaveLength(1);
    expect(tomorrow.state.memories[2]?.recalls).toBe(2);
  });
});

describe("the memories held most firmly", () => {
  it("are lasting ones, the firmest first", () => {
    const state = holding([
      memory("m1", "One.", { strength: 0.9 }),
      memory("m2", "Two.", { strength: 0.3, tier: "long" }),
      memory("m3", "Three.", { strength: 0.7, tier: "long" }),
    ]);

    expect(firmest(state, DAY, 5).map((kept) => kept.id)).toStrictEqual([
      "m3",
      "m2",
    ]);
  });
});

describe("a new memory", () => {
  it("is kept as a recent one", () => {
    const { report, state } = consolidate(
      emptyMemory(),
      proposing("  The ferry   was late. "),
      DAY
    );

    expect(state.memories).toStrictEqual([memory("m1", "The ferry was late.")]);
    expect(state.made).toBe(1);
    expect(report.verdicts).toMatchObject([{ kept: true, kind: "memory" }]);
  });

  it("is turned down if it is empty, too long or already known", () => {
    const { report, state } = consolidate(
      holding([memory("m1", "The ferry was late.")]),
      proposing(" ", "x".repeat(MAX_LENGTH.memory + 1), "the ferry was LATE."),
      DAY
    );

    expect(state.memories).toHaveLength(1);
    expect(report.verdicts.map((verdict) => verdict.why)).toStrictEqual([
      "There was nothing in it.",
      "It was too long.",
      "Bigfish remembers that already.",
    ]);
  });

  it("is turned down once a night has taken in all it can", () => {
    const texts = Array.from(
      { length: MEMORIES_PER_SLEEP + 1 },
      (_unused, index) => `A ${word(index)} thing.`
    );

    const { report, state } = consolidate(
      emptyMemory(),
      proposing(...texts),
      DAY
    );

    expect(state.memories).toHaveLength(MEMORIES_PER_SLEEP);
    expect(report.verdicts.at(-1)).toMatchObject({
      kept: false,
      why: "That was more than one night can take in.",
    });
  });
});

describe("when there is no room for a new memory", () => {
  it("takes the place of the faintest recent one, if that is fainter", () => {
    const held = full("short", 0.9);
    held[3] = memory("m4", "A faint thing.", { strength: 0.2 });

    const { report, state } = consolidate(
      holding(held),
      proposing("The ferry was late."),
      DAY
    );

    expect(state.memories).toHaveLength(SLOTS.short);
    expect(textsOf(state)).toContain("The ferry was late.");
    expect(report.forgotten.map((gone) => gone.id)).toStrictEqual(["m4"]);
  });

  it("is turned down if nothing is fainter", () => {
    const { report, state } = consolidate(
      holding(full("short", 0.9)),
      proposing("The ferry was late."),
      DAY
    );

    expect(textsOf(state)).not.toContain("The ferry was late.");
    expect(report.verdicts[0]?.why).toBe(
      "There was no room, and nothing fainter to let go of."
    );
  });

  it("does not count lasting memories against the room for recent ones", () => {
    const { state } = consolidate(
      holding(full("long", 0.9)),
      proposing("The ferry was late."),
      DAY
    );

    expect(state.memories).toHaveLength(SLOTS.long + 1);
  });
});

describe("a subject Bigfish has plenty of memories about", () => {
  const rainy = [
    memory("m1", "Rain on the roof.", { strength: 0.9 }),
    memory("m2", "Rain in the cove.", { strength: 0.3 }),
    memory("m3", "Rain at the jetty.", { strength: 0.9, tier: "long" }),
    memory("m4", "Rain over the shed.", { strength: 0.9 }),
  ];

  it("only gets another by pushing the faintest of them out", () => {
    const { report, state } = consolidate(
      holding(rainy),
      proposing("Rain smells of ferns."),
      DAY
    );

    expect(state.memories).toHaveLength(4);
    expect(report.forgotten.map((gone) => gone.id)).toStrictEqual(["m2"]);
  });

  it("gets no more if none of them is fainter", () => {
    const firm = rainy.map((kept) => ({ ...kept, strength: 0.9 }));

    const { report, state } = consolidate(
      holding(firm),
      proposing("Rain smells of ferns."),
      DAY
    );

    expect(state.memories).toStrictEqual(firm);
    expect(report.verdicts[0]?.why).toBe(
      "Bigfish has enough memories about that already."
    );
  });

  it("is held to two memories for any two subjects together", () => {
    const pairs = [
      memory("m1", "Rain makes the moss shine.", { strength: 0.2 }),
      memory("m2", "Moss drinks the rain.", { strength: 0.9 }),
    ];

    const { report, state } = consolidate(
      holding(pairs),
      proposing("After rain the moss is cold."),
      DAY
    );

    expect(textsOf(state)).toStrictEqual([
      "Moss drinks the rain.",
      "After rain the moss is cold.",
    ]);
    expect(report.forgotten.map((gone) => gone.id)).toStrictEqual(["m1"]);
  });
});

describe("rewriting a memory", () => {
  it("changes its words and leaves it where it was", () => {
    const state = holding([
      memory("m1", "The ferry was late.", { recalls: 2, tier: "long" }),
    ]);

    const { report, state: after } = consolidate(
      state,
      {
        memories: [{ revises: "m1", text: "The ferry is often late." }],
        skills: [],
        trait: null,
      },
      DAY + 5
    );

    expect(after.memories).toStrictEqual([
      memory("m1", "The ferry is often late.", {
        recalls: 2,
        tier: "long",
        touchedOn: DAY + 5,
      }),
    ]);
    expect(after.made).toBe(1);
    expect(report.verdicts[0]?.why).toBe(
      'It took the place of "The ferry was late."'
    );
  });
});

describe("rewriting one memory of several", () => {
  it("leaves the others as they were", () => {
    const frogs = memory("m2", "The frogs sang all night.");
    const state = holding([memory("m1", "The ferry was late."), frogs]);

    const { state: after } = consolidate(
      state,
      {
        memories: [{ revises: "m1", text: "The ferry is often late." }],
        skills: [],
        trait: null,
      },
      DAY + 5
    );

    expect(textsOf(after)).toStrictEqual([
      "The ferry is often late.",
      "The frogs sang all night.",
    ]);
    expect(after.memories[1]).toStrictEqual(frogs);
  });
});

describe("a night's sleep", () => {
  it("lets go of what has faded away", () => {
    const { report, state } = consolidate(
      holding([
        memory("m1", "The ferry was late.", { strength: 0.06 }),
        memory("m2", "Rain on the roof."),
      ]),
      proposing(),
      DAY + 12
    );

    expect(textsOf(state)).toStrictEqual(["Rain on the roof."]);
    expect(report.forgotten.map((gone) => gone.id)).toStrictEqual(["m1"]);
  });

  it("makes a lasting memory of one that keeps coming to mind", () => {
    const { report, state } = consolidate(
      holding([
        memory("m1", "The ferry was late.", { recalls: 3, strength: 0.8 }),
        memory("m2", "Rain on the roof.", { recalls: 2 }),
      ]),
      proposing(),
      DAY + 12
    );

    expect(report.lasting).toStrictEqual(["m1"]);
    expect(state.memories[0]).toMatchObject({
      tier: "long",
      touchedOn: DAY + 12,
    });
    expect(state.memories[0]?.strength).toBeCloseTo(0.4);
    expect(state.memories[1]?.tier).toBe("short");
  });

  it("pushes out the faintest lasting memory for a firmer one", () => {
    const held = full("long", 0.9);
    held[0] = memory("m1", "A faint thing.", { strength: 0.1, tier: "long" });

    const coming = memory("m99", "The ferry was late.", {
      recalls: 3,
      strength: 0.8,
    });

    const { report, state } = consolidate(
      holding([...held, coming]),
      proposing(),
      DAY
    );

    expect(report.lasting).toStrictEqual(["m99"]);
    expect(report.forgotten.map((gone) => gone.id)).toStrictEqual(["m1"]);
    expect(state.memories).toHaveLength(SLOTS.long);
  });

  it("leaves a recent memory recent if every lasting one is firmer", () => {
    const coming = memory("m99", "The ferry was late.", { recalls: 3 });

    const { report, state } = consolidate(
      holding([...full("long", 0.9), coming]),
      proposing(),
      DAY
    );

    expect(report.lasting).toStrictEqual([]);
    expect(state.memories.at(-1)?.tier).toBe("short");
  });
});

describe("something learnt", () => {
  it("is kept, one a night", () => {
    const { report, state } = consolidate(
      emptyMemory(),
      {
        memories: [],
        skills: [
          { revises: null, text: "A nap only works when I am tired." },
          { revises: null, text: "The jetty is a long walk." },
        ],
        trait: null,
      },
      DAY
    );

    expect(state.skills).toStrictEqual([
      { id: "s1", madeOn: DAY, text: "A nap only works when I am tired." },
    ]);
    expect(report.verdicts.map((verdict) => verdict.kept)).toStrictEqual([
      true,
      false,
    ]);
  });

  it("pushes the oldest out when there is no more room", () => {
    let state = emptyMemory();

    for (let night = 0; night <= SKILL_SLOTS; night += 1) {
      ({ state } = consolidate(
        state,
        learning(`Lesson ${night}.`),
        DAY + night
      ));
    }

    expect(state.skills).toHaveLength(SKILL_SLOTS);
    expect(state.skills[0]?.text).toBe("Lesson 1.");
  });

  it("can take the place of an earlier lesson", () => {
    const first = consolidate(emptyMemory(), learning("Naps are short."), DAY);

    const { state } = consolidate(
      first.state,
      learning("Naps are short, and better at home.", "s1"),
      DAY + 1
    );

    expect(state.skills.map((skill) => skill.text)).toStrictEqual([
      "Naps are short, and better at home.",
    ]);
  });
});

describe("a way Bigfish has changed", () => {
  it("is kept", () => {
    const { state } = consolidate(
      emptyMemory(),
      changing("You have grown fond of rainy mornings."),
      DAY
    );

    expect(state.traits).toStrictEqual([
      { id: "t1", madeOn: DAY, text: "You have grown fond of rainy mornings." },
    ]);
  });

  it("is not kept so soon after the last one", () => {
    const first = consolidate(emptyMemory(), changing("One."), DAY);

    const soon = consolidate(
      first.state,
      changing("Two."),
      DAY + TRAIT_EVERY_DAYS - 1
    );

    expect(soon.state.traits).toHaveLength(1);
    expect(soon.report.verdicts[0]?.why).toBe(
      "Bigfish changed not long ago, and does not change that fast."
    );
  });

  it("is never more than two: the older one goes", () => {
    let state = emptyMemory();

    for (const [index, trait] of ["One.", "Two.", "Three."].entries()) {
      ({ state } = consolidate(
        state,
        changing(trait),
        DAY + index * TRAIT_EVERY_DAYS
      ));
    }

    expect(state.traits.map((note) => note.text)).toStrictEqual([
      "Two.",
      "Three.",
    ]);
  });

  it("is turned down if it is too long", () => {
    const { state } = consolidate(
      emptyMemory(),
      changing("x".repeat(MAX_LENGTH.trait + 1)),
      DAY
    );

    expect(state.traits).toStrictEqual([]);
  });
});

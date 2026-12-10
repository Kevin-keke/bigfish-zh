import { describe, expect, it } from "bun:test";

import {
  cueOf,
  isQuiet,
  remember,
  wonder,
} from "../../src/server/memory/cue.ts";
import type { Memory, MemoryState } from "../../src/server/memory/memory.ts";
import { emptyMemory } from "../../src/server/memory/memory.ts";
import type { QuestionState } from "../../src/server/memory/questions.ts";
import { emptyQuestions } from "../../src/server/memory/questions.ts";
import { observe } from "../../src/server/mind/observation.ts";
import { DAY_MS } from "../../src/world/clock.ts";
import { createWorld } from "../../src/world/world.ts";

const START = 200 * DAY_MS;

const memory = (id: string, text: string, tier: Memory["tier"]): Memory => ({
  id,
  // Made the day before the one these tests are set on.
  madeOn: 0,
  recalls: 0,
  strength: 0.5,
  text,
  tier,
  touchedOn: 0,
});

const held: MemoryState = {
  ...emptyMemory(),
  memories: [
    memory("m1", "A nap in the Hollow is best when it rains.", "long"),
    memory("m2", "The ferry was late.", "short"),
    memory("m3", "Moss grows on the shed roof.", "long"),
  ],
};

/** Bigfish at home on the first morning, having just heard some news. */
const atHome = (news: string[] = []) =>
  observe(
    createWorld(1, START),
    START,
    1,
    news.map((text) => ({ at: START, kind: "arrived" as const, text }))
  );

describe("what is going on, as a memory might share it", () => {
  it("is the place, what it is for, the weather and the news", () => {
    const observation = atHome(["The ferry came in."]);

    expect(cueOf(observation)).toBe(
      `洼地. nap. ${observation.weather}. The ferry came in.`
    );
  });

  it("is the landmark, out at one, where there is nothing to be done", () => {
    const world = createWorld(1, START);

    const observation = observe(
      {
        ...world,
        creature: {
          ...world.creature,
          activity: { ...world.creature.activity, landmark: "wall" },
        },
      },
      START,
      1,
      []
    );

    expect(cueOf(observation)).toBe(`旧石墙. ${observation.weather}`);
  });

  it("has the tide in it, where the sea can be seen", () => {
    const world = createWorld(1, START);

    const observation = observe(
      {
        ...world,
        creature: {
          ...world.creature,
          activity: { ...world.creature.activity, placeId: "cove" },
        },
      },
      START,
      1,
      []
    );

    expect(observation.tide).not.toBeNull();
    expect(cueOf(observation)).toBe(
      `海湾. paddle. ${observation.weather}. ${observation.tide} tide`
    );
    expect(atHome().tide).toBeNull();
  });

  it("has in it what only Bigfish was there to see", () => {
    const observation = observe(createWorld(1, START), START, 1, [
      {
        aside: "One croaked and the rest answered.",
        at: START,
        kind: "finished",
        text: "Bigfish sat with the frogs.",
      },
    ]);

    expect(cueOf(observation)).toContain(
      "Bigfish sat with the frogs. One croaked and the rest answered."
    );
  });
});

describe("what an observation brings to mind", () => {
  it("is the memories that share a subject with it", () => {
    const { remembered, state } = remember(held, atHome());

    expect(remembered.recalled).toStrictEqual([
      "A nap in the Hollow is best when it rains.",
    ]);
    expect(state.memories[0]?.recalls).toBe(1);
  });

  it("takes in the news as well", () => {
    const { remembered } = remember(held, atHome(["The ferry came in."]));

    expect(remembered.recalled).toContain("The ferry was late.");
  });

  it("comes with the lasting memories, whatever is going on", () => {
    const { remembered } = remember(held, atHome());

    expect(remembered.known).toStrictEqual([
      "A nap in the Hollow is best when it rains.",
      "Moss grows on the shed roof.",
    ]);
  });

  it("is nothing when Bigfish remembers nothing", () => {
    const empty = emptyMemory();
    const { remembered, state } = remember(empty, atHome());

    expect(remembered).toStrictEqual({ known: [], recalled: [] });
    expect(state).toBe(empty);
  });
});

const carrying: QuestionState = {
  ...emptyQuestions(),
  questions: [
    {
      against: 0,
      askedOn: 0,
      borne: 0,
      days: 2,
      deeds: 0,
      id: "q1",
      lastOn: 0,
      stage: "carried",
      text: "Where does the ferry go at night?",
      view: null,
      viewOn: null,
    },
  ],
};

describe("a quiet moment", () => {
  it("is one with no need low and nothing new but what Bigfish did", () => {
    const calm = atHome();
    const hungry = { ...calm, needs: { ...calm.needs, belly: 0.3 } };

    const startled = {
      ...calm,
      news: [{ at: START, kind: "gift" as const, text: "Something was left." }],
    };

    expect(isQuiet(calm)).toBeTruthy();
    expect(isQuiet(atHome(["Bigfish reached the Hollow."]))).toBeTruthy();
    expect(isQuiet(hungry)).toBeFalsy();
    expect(isQuiet(startled)).toBeFalsy();
  });

  it("is when a question Bigfish carries comes back, once", () => {
    const first = wonder(carrying, atHome());
    const second = wonder(first.state, atHome());

    expect(first.remembered.wondering).toStrictEqual({
      text: "Where does the ferry go at night?",
      view: null,
    });
    expect(first.remembered.wonders).toStrictEqual([
      "Where does the ferry go at night?",
    ]);
    expect(second.remembered.wondering).toBeNull();
    expect(second.state).toBe(first.state);
  });

  it("brings nothing back when Bigfish is carrying nothing", () => {
    const none = wonder(emptyQuestions(), atHome());

    expect(none.remembered).toStrictEqual({ wondering: null, wonders: [] });
  });
});

import { describe, expect, it } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import type { LoopState, Progress, Step } from "../../src/server/heartbeat.ts";
import { beat, createLoop, paceOf } from "../../src/server/heartbeat.ts";
import type { Act, Mind, Spend } from "../../src/server/mind/mind.ts";
import { TurnError } from "../../src/server/mind/mind.ts";
import type { Moderate } from "../../src/server/mind/moderation.ts";
import { trustWords } from "../../src/server/mind/moderation.ts";
import type { Observation } from "../../src/server/mind/observation.ts";
import type { Action, ActionResult } from "../../src/world/actions.ts";
import {
  AWAKE_MS,
  DAY_MS,
  MINUTE,
  SECOND,
  SLEEP_MS,
  WAKE_EVERY_MS,
  dayStartAt,
  isSleepTime,
} from "../../src/world/clock.ts";
import { isUncovered } from "../../src/world/landmarks.ts";
import type { World, WorldEvent } from "../../src/world/world.ts";
import { createWorld } from "../../src/world/world.ts";

const SEED = 5;

/** A morning, as Bigfish wakes. */
const START = dayStartAt(200 * DAY_MS);

/** A mind that does as it is told and keeps a record of what it was shown. */
const scripted = (
  actions: Action[],
  thought = "Just because.",
  moderate: Moderate = trustWords
) => {
  const seen: Observation[] = [];
  const results: ActionResult[] = [];

  const mind: Mind = {
    moderate,
    takeTurn: async (observation, act) => {
      seen.push(observation);

      for (const action of actions) {
        // oxlint-disable-next-line no-await-in-loop -- actions happen in order.
        results.push(await act({ action, id: `test-${seen.length}` }));
      }

      return { thought };
    },
  };

  return { mind, results, seen };
};

/** What a turn on a model might cost, with a given share of it cached. */
const spendOf = (input: number, cached: number): Spend => ({
  dollars: 0.02,
  model: "test-model",
  usage: { cached, input, output: 50, reasoning: 0 },
});

/** A mind that does nothing, and charges for it. */
const costing = (spend: Spend): Mind => ({
  moderate: trustWords,
  takeTurn: () => Promise.resolve({ spend, thought: null }),
});

/** A mind with nothing to do and nothing to say. */
const quiet: Mind = {
  moderate: trustWords,
  takeTurn: () => Promise.resolve({ thought: null }),
};

/** A check that fails everything, and one that cannot be made at all. */
const unfit: Moderate = () => Promise.resolve(false);
const down: Moderate = () => Promise.reject(new Error("No answer."));

/** A check that passes everything, and takes its time over it. */
const unhurried: Moderate = async () => {
  await sleep(40);

  return true;
};

/** Somewhere to save steps that can be looked at afterwards. */
const remembering = () => {
  const steps: Step[] = [];
  const results = new Map<string, ActionResult>();

  const progress: Progress = {
    resultOf: (callId) => results.get(callId) ?? null,
    save: (step) => {
      steps.push(step);

      if (step.done !== null) {
        results.set(step.done.callId, step.done.result);
      }
    },
  };

  return { progress, steps };
};

interface Fresh {
  world: World;
  loop: LoopState;
}

const fresh = (at = START): Fresh => ({
  loop: createLoop(at),
  world: createWorld(SEED, at),
});

describe("heartbeat", () => {
  it("gives the mind a turn when Bigfish has nothing on", async () => {
    const { world, loop } = fresh();
    const { mind, seen } = scripted([{ place: "patch", type: "go_to" }]);
    const next = await beat(world, loop, mind, START);

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ heartbeat: 1, place: "hollow" });
    expect(next.world.creature.activity.kind).toBe("walking");
    expect(next.loop).toMatchObject({ thought: "Just because.", turns: 1 });
  });

  it("waits for a walk to end before asking the mind again", async () => {
    const { world, loop } = fresh();
    const { mind, seen } = scripted([{ place: "patch", type: "go_to" }]);
    const walking = await beat(world, loop, mind, START);
    const arrival = walking.world.creature.activity.endsAt ?? 0;
    expect(walking.loop.nextBeatAt).toBe(arrival);

    const midway = await beat(
      walking.world,
      walking.loop,
      mind,
      START + SECOND
    );

    expect(seen).toHaveLength(1);
    expect(midway.loop.turns).toBe(1);
    expect(midway.loop.nextBeatAt).toBe(arrival);
  });

  it("tells the mind what happened since it last looked", async () => {
    const { world, loop } = fresh();
    const { mind, seen } = scripted([{ place: "patch", type: "go_to" }]);
    const walking = await beat(world, loop, mind, START);
    const arrival = walking.world.creature.activity.endsAt ?? 0;

    const watcher = scripted([]);

    const arrived = await beat(
      walking.world,
      walking.loop,
      watcher.mind,
      arrival
    );

    expect(seen).toHaveLength(1);
    expect(watcher.seen[0]?.news).toMatchObject([{ kind: "arrived" }]);
    expect(watcher.seen[0]?.place).toBe("patch");
    expect(arrived.loop.inbox).toStrictEqual([]);
  });

  it("shows the mind what the moment brings to mind", async () => {
    const { world, loop } = fresh();
    const { mind, seen } = scripted([]);
    await beat(world, loop, mind, START, {
      remember: (observation) => ({
        known: ["The ferry is often late."],
        recalled: [`Day ${observation.day} at ${observation.place}.`],
      }),
    });

    expect(seen[0]).toMatchObject({
      known: ["The ferry is often late."],
      recalled: ["Day 1 at hollow."],
    });
  });

  it("comes back sooner when Bigfish is lively than when Bigfish is worn out", async () => {
    const lively = fresh();
    lively.world.creature.needs.rest = 1;
    const tired = fresh();
    tired.world.creature.needs.rest = 0.1;
    const { mind } = scripted([]);

    const quick = await beat(lively.world, lively.loop, mind, START);
    const slow = await beat(tired.world, tired.loop, mind, START);
    expect(quick.loop.nextBeatAt - START).toBeLessThan(25 * SECOND);
    expect(slow.loop.nextBeatAt - START).toBeGreaterThan(75 * SECOND);
  });

  it("lets the mind do only one thing each turn", async () => {
    const { world, loop } = fresh();

    const { mind, results } = scripted([
      { place: "patch", type: "go_to" },
      { place: "cove", type: "go_to" },
    ]);

    const next = await beat(world, loop, mind, START);
    expect(results.map((result) => result.ok)).toStrictEqual([true, false]);
    expect(next.world.creature.activity.route).toStrictEqual([
      "hollow",
      "patch",
    ]);
  });

  it("sends Bigfish to bed at bedtime without asking the mind", async () => {
    const bedtime = START + AWAKE_MS;
    const { world, loop } = fresh(bedtime);
    const { mind, seen } = scripted([{ place: "cove", type: "go_to" }]);

    const asleep = await beat(world, loop, mind, bedtime);
    expect(seen).toHaveLength(0);
    expect(asleep.world.creature.activity.kind).toBe("sleeping");
    expect(asleep.loop.nextBeatAt).toBe(bedtime + SLEEP_MS);
    expect(asleep.loop.thought).toBeNull();
  });

  it("wakes the mind half an hour on with the news of the sleep", async () => {
    const bedtime = START + AWAKE_MS;
    const { world, loop } = fresh(bedtime);
    const { mind, seen } = scripted([{ place: "cove", type: "go_to" }]);

    const asleep = await beat(world, loop, mind, bedtime);

    const woken = await beat(
      asleep.world,
      asleep.loop,
      mind,
      bedtime + SLEEP_MS
    );

    expect(seen).toHaveLength(1);
    expect(seen[0]?.news).toMatchObject([{ kind: "slept" }, { kind: "woke" }]);
    expect(woken.world.creature.activity.kind).toBe("walking");
  });

  it("sends Bigfish to bed four times in a day", async () => {
    const { mind, seen } = scripted([]);
    const beds: string[] = [];

    for (let nth = 1; nth <= 4; nth += 1) {
      const bedtime = START + nth * WAKE_EVERY_MS - SLEEP_MS;
      const { world, loop } = fresh(bedtime);
      // oxlint-disable-next-line no-await-in-loop -- one sleep after another.
      const asleep = await beat(world, loop, mind, bedtime);
      const wakes = (asleep.loop.nextBeatAt ?? 0) - bedtime;
      beds.push(`${asleep.world.creature.activity.kind} ${wakes / MINUTE}`);
    }

    expect(seen).toHaveLength(0);
    expect(beds).toStrictEqual(Array.from({ length: 4 }, () => "sleeping 30"));
  });

  it("backs off further each time the mind fails, then recovers", async () => {
    const { world, loop } = fresh();

    const broken: Mind = {
      moderate: trustWords,
      takeTurn: (_observation: Observation, _act: Act) =>
        Promise.reject(new Error("The mind is unreachable.")),
    };

    const first = await beat(world, loop, broken, START);
    expect(first.loop).toMatchObject({ failures: 1, turns: 1 });
    const firstWait = first.loop.nextBeatAt - START;

    const retryAt = first.loop.nextBeatAt;
    const second = await beat(first.world, first.loop, broken, retryAt);
    expect(second.loop.failures).toBe(2);
    expect(second.loop.nextBeatAt - retryAt).toBe(firstWait * 2);

    const { mind } = scripted([]);

    const recovered = await beat(
      second.world,
      second.loop,
      mind,
      second.loop.nextBeatAt
    );

    expect(recovered.loop.failures).toBe(0);
  });

  it("never waits more than ten minutes after a failure", async () => {
    const { world, loop } = fresh();

    const broken: Mind = {
      moderate: trustWords,
      takeTurn: () => Promise.reject(new Error("The mind is unreachable.")),
    };

    const next = await beat(world, { ...loop, failures: 30 }, broken, START);
    expect(next.loop.nextBeatAt - START).toBe(10 * MINUTE);
  });
});

describe("the record of a turn", () => {
  it("says what Bigfish did and whether the world allowed it", async () => {
    const { world, loop } = fresh();
    const { mind } = scripted([{ place: "patch", type: "go_to" }]);
    const { turn } = await beat(world, loop, mind, START);

    expect(turn).toStrictEqual({
      accepted: true,
      action: "go_to patch",
      at: START,
      error: null,
      heartbeat: 1,
      ok: true,
      spend: null,
      thought: "Just because.",
    });
  });

  it("says what Bigfish thought, unless the thought was not fit to show", async () => {
    const { world, loop } = fresh();
    const shown = await beat(world, loop, scripted([]).mind, START);

    const hidden = await beat(
      world,
      loop,
      scripted([], "Just because.", unfit).mind,
      START
    );

    expect(shown.turn?.thought).toBe("Just because.");
    expect(hidden.turn?.thought).toBeNull();
  });

  it("says what the turn cost, when the mind is one that costs", async () => {
    const { world, loop } = fresh();
    const spend = spendOf(4000, 3000);
    const { turn } = await beat(world, loop, costing(spend), START);

    expect(turn).toMatchObject({ action: null, ok: true, spend });
  });

  it("still counts the cost of a turn that went wrong", async () => {
    const { world, loop } = fresh();
    const spend = spendOf(4000, 0);

    const broken: Mind = {
      moderate: trustWords,
      takeTurn: () => Promise.reject(new TurnError("It timed out.", spend)),
    };

    const { turn } = await beat(world, loop, broken, START);

    expect(turn).toMatchObject({ error: "It timed out.", ok: false, spend });
  });

  it("passes on what an earlier turn turned out to cost", async () => {
    const { world, loop } = fresh();
    const { progress, steps } = remembering();
    const settled = [{ heartbeat: 4, spend: spendOf(30_000, 27_000) }];

    const late: Mind = {
      moderate: trustWords,
      takeTurn: () => Promise.resolve({ settled, thought: null }),
    };

    const after = await beat(world, loop, late, START, { progress });

    expect(steps.at(-1)?.settled).toStrictEqual(settled);
    // It counts towards how well the cache is doing, as a turn's own cost does.
    expect(after.loop.cache).toStrictEqual({ cached: 27_000, input: 30_000 });
    expect(after.turn?.spend).toBeNull();
  });

  it("passes it on from a turn that went wrong, too", async () => {
    const { world, loop } = fresh();
    const { progress, steps } = remembering();
    const settled = [{ heartbeat: 4, spend: spendOf(30_000, 27_000) }];

    const broken: Mind = {
      moderate: trustWords,
      takeTurn: () => Promise.reject(new TurnError("It broke.", null, settled)),
    };

    const { turn } = await beat(world, loop, broken, START, { progress });

    expect(turn).toMatchObject({ error: "It broke.", ok: false });
    expect(steps.at(-1)?.settled).toStrictEqual(settled);
  });

  it("is left out when the mind was not asked", async () => {
    const bedtime = START + AWAKE_MS;
    const { world, loop } = fresh(bedtime);
    const { mind } = scripted([]);

    const { turn } = await beat(world, loop, mind, bedtime);

    expect(turn).toBeNull();
  });
});

/** A waking moment with the sea over the rock pools, and Bigfish out at them. */
const caught = (): Fresh & { at: number } => {
  const at = Array.from(
    { length: 60 },
    (_, step) => START + MINUTE + step * 10 * MINUTE
  ).find(
    (moment) => !(isSleepTime(moment) || isUncovered("pools", moment, SEED))
  );

  if (at === undefined) {
    throw new Error("The sea is never over the rock pools.");
  }

  const { world, loop } = fresh(at);

  return {
    at,
    loop,
    world: {
      ...world,
      creature: {
        ...world.creature,
        activity: {
          endsAt: null,
          kind: "idle",
          landmark: "pools",
          placeId: "cove",
          startedAt: at,
        },
      },
      found: ["pools"],
    },
  };
};

describe("the tide", () => {
  it("walks Bigfish back from the rock pools as it comes in, without asking the mind", async () => {
    const { at, world, loop } = caught();
    const { mind, seen } = scripted([{ type: "wander" }]);

    const turned = await beat(world, loop, mind, at);
    const walk = turned.world.creature.activity;

    expect(seen).toHaveLength(0);
    expect(turned.turn).toBeNull();
    expect(walk).toMatchObject({ kind: "walking", leaving: "pools" });
    expect(turned.loop.nextBeatAt).toBe<number | null>(walk.endsAt);
    expect(turned.events.map((event) => event.text)).toStrictEqual([
      "The tide came in over 岩石池, and Bigfish went back up to 海湾.",
    ]);
  });

  it("tells the mind of it on the turn after", async () => {
    const { at, world, loop } = caught();
    const { mind, seen } = scripted([]);

    const turned = await beat(world, loop, mind, at);
    await beat(turned.world, turned.loop, mind, turned.loop.nextBeatAt);

    expect(seen).toHaveLength(1);
    expect(seen[0]?.landmark).toBeNull();
    expect(seen[0]?.news.map((event) => event.kind)).toContain("happened");
    expect(seen[0]?.tidal).toStrictEqual({ drySeconds: 0, landmark: "pools" });
  });
});

describe("resting", () => {
  it("puts Bigfish to bed without asking the mind, however early it is", async () => {
    const { world, loop } = fresh();
    const { mind, seen } = scripted([{ place: "cove", type: "go_to" }]);
    const restUntil = START + 2.5 * DAY_MS;
    const next = await beat(world, loop, mind, START, { restUntil });

    expect(seen).toHaveLength(0);
    expect(next.world.creature.activity.kind).toBe("sleeping");
    // The first waking after the rest is over.
    expect(next.loop.nextBeatAt).toBe(START + 2.5 * DAY_MS + WAKE_EVERY_MS);
    expect(next.events).toMatchObject([
      { text: "Bigfish was worn out and turned in early." },
    ]);
  });

  it("gives the mind its turns back once the rest is over", async () => {
    const { world, loop } = fresh();
    const { mind, seen } = scripted([]);
    const restUntil = START - SECOND;
    await beat(world, loop, mind, START, { restUntil });

    expect(seen).toHaveLength(1);
  });
});

describe("the pace", () => {
  it("is the usual one until there is enough to judge the cache by", () => {
    expect(paceOf({ cached: 0, input: 0 })).toBe(1);
    expect(paceOf({ cached: 0, input: 19_000 })).toBe(1);
  });

  it("is the usual one while the cache covers what it should", () => {
    expect(paceOf({ cached: 60_000, input: 100_000 })).toBe(1);
    expect(paceOf({ cached: 95_000, input: 100_000 })).toBe(1);
  });

  it("slows as the cache covers less, down to a quarter of the speed", () => {
    expect(paceOf({ cached: 30_000, input: 100_000 })).toBeCloseTo(2.5, 10);
    expect(paceOf({ cached: 0, input: 100_000 })).toBe(4);
  });

  it("leaves longer between turns when the cache stops helping", async () => {
    const { world, loop } = fresh();

    const warm = await beat(
      world,
      loop,
      costing(spendOf(30_000, 27_000)),
      START
    );

    const cold = await beat(world, loop, costing(spendOf(30_000, 0)), START);

    expect(cold.loop.nextBeatAt - START).toBe(
      (warm.loop.nextBeatAt - START) * 4
    );
  });
});

describe("news that comes while Bigfish is in the middle of something", () => {
  /** A few seconds into whatever Bigfish began at the start. */
  const SOON = START + 10 * SECOND;

  const gift: WorldEvent = {
    at: SOON,
    kind: "gift",
    text: "Bigfish found a note from Sam in the letterbox and kept it.",
  };

  /** Bigfish part-way through something, with news the mind has not heard. */
  const midway = async (action: Action, news: WorldEvent) => {
    const { world, loop } = fresh();
    const began = await beat(world, loop, scripted([action]).mind, START);

    return {
      loop: { ...began.loop, inbox: [news], nextBeatAt: SOON },
      world: began.world,
    };
  };

  it("cuts a sit short for news of a gift", async () => {
    const sitting = await midway({ minutes: 10, type: "wait" }, gift);
    const { mind, seen } = scripted([{ place: "patch", type: "go_to" }]);
    const next = await beat(sitting.world, sitting.loop, mind, SOON);

    expect(seen[0]?.news).toStrictEqual([gift]);
    // A sit can be dropped, so Bigfish is free to do something about it.
    expect(next.turn).toMatchObject({ accepted: true, action: "go_to patch" });
    expect(next.loop.inbox).toHaveLength(0);
  });

  it("leaves anything else to be finished first", async () => {
    const walking = await midway({ place: "patch", type: "go_to" }, gift);
    const { mind, seen } = scripted([]);
    const next = await beat(walking.world, walking.loop, mind, SOON);

    expect(seen).toHaveLength(0);
    expect(next.loop.inbox).toStrictEqual([gift]);
    expect(next.loop.nextBeatAt).toBe<number | null>(
      walking.world.creature.activity.endsAt
    );
  });

  it("does not cut a sit short for news of any other kind", async () => {
    const read: WorldEvent = {
      ...gift,
      kind: "read",
      text: "Bigfish read it.",
    };

    const sitting = await midway({ minutes: 10, type: "wait" }, read);
    const { mind, seen } = scripted([]);
    const next = await beat(sitting.world, sitting.loop, mind, SOON);

    expect(seen).toHaveLength(0);
    expect(next.loop.inbox).toStrictEqual([read]);
  });
});

describe("checking Bigfish's words", () => {
  const hello: Action = { text: "Hello there!", type: "say" };

  it("says words that pass the check", async () => {
    const { world, loop } = fresh();
    const { mind, results } = scripted([hello]);
    const next = await beat(world, loop, mind, START);

    expect(results[0]?.ok).toBeTruthy();
    expect(next.world.said?.text).toBe("Hello there!");
    expect(next.events).toMatchObject([{ kind: "said" }]);
  });

  it("takes down what Bigfish said as the next turn begins", async () => {
    const { world, loop } = fresh();
    const { mind } = scripted([hello]);
    const spoke = await beat(world, loop, mind, START);
    const { progress, steps } = remembering();

    const next = await beat(
      spoke.world,
      spoke.loop,
      quiet,
      spoke.loop.nextBeatAt,
      { progress }
    );

    expect(spoke.world.said?.text).toBe("Hello there!");
    // It is down from the step that begins the turn, with the thought.
    expect(steps[0]?.world.said).toBeNull();
    expect(steps[0]?.loop.thought).toBeNull();
    expect(next.world.said).toBeNull();
  });

  it("takes it down when the world sends Bigfish to bed", async () => {
    const bedtime = START + AWAKE_MS;
    const { world, loop } = fresh(bedtime);
    const spoken = { ...world, said: { at: bedtime, text: "Hello there!" } };
    const asleep = await beat(spoken, loop, quiet, bedtime);

    expect(asleep.world.creature.activity.kind).toBe("sleeping");
    expect(asleep.world.said).toBeNull();
  });

  it("leaves it up while Bigfish is part-way through something", async () => {
    const { world, loop } = fresh();
    const { mind } = scripted([{ place: "patch", type: "go_to" }]);
    const walking = await beat(world, loop, mind, START);
    const said = { at: START, text: "Hello there!" };

    const next = await beat(
      { ...walking.world, said },
      walking.loop,
      quiet,
      START + SECOND
    );

    expect(next.turn).toBeNull();
    expect(next.world.said).toStrictEqual(said);
  });

  it("never says words that fail it, and tells the mind so", async () => {
    const { world, loop } = fresh();
    const { mind, results } = scripted([hello], "Just because.", unfit);
    const next = await beat(world, loop, mind, START);

    expect(results[0]).toMatchObject({ ok: false });
    expect(next.world.said).toBeNull();
    expect(next.events).toHaveLength(0);
    expect(next.turn).toMatchObject({ accepted: false, ok: true });
  });

  it("never looks up words that fail it either", async () => {
    const start = fresh();

    const world = {
      ...start.world,
      creature: {
        ...start.world.creature,
        activity: {
          ...start.world.creature.activity,
          placeId: "cafe" as const,
        },
      },
    };

    const look: Action = { topic: "something unkind", type: "browse" };
    const refused = scripted([look], "Just because.", unfit);
    const allowed = scripted([look]);
    const not = await beat(world, start.loop, refused.mind, START);
    const done = await beat(world, start.loop, allowed.mind, START);

    expect(refused.results[0]).toMatchObject({ ok: false });
    expect(not.world.creature.activity.kind).toBe("idle");
    expect(allowed.results[0]).toMatchObject({ ok: true });
    expect(done.world.creature.activity.kind).toBe("browsing");
  });

  it("never makes what is asked for in words that fail it", async () => {
    const start = fresh();

    const world = {
      ...start.world,
      creature: {
        ...start.world.creature,
        activity: {
          ...start.world.creature.activity,
          placeId: "shed" as const,
        },
      },
    };

    const make: Action = { type: "make", what: "something unkind" };
    const refused = scripted([make], "Just because.", unfit);
    const allowed = scripted([make]);
    const not = await beat(world, start.loop, refused.mind, START);
    const done = await beat(world, start.loop, allowed.mind, START);

    expect(refused.results[0]).toMatchObject({ ok: false });
    expect(not.world.creature.activity.kind).toBe("idle");
    expect(allowed.results[0]).toMatchObject({ ok: true });
    expect(done.world.creature.activity.kind).toBe("making");
  });

  it("never writes words that fail it for X, as a post or as an answer", async () => {
    const { world, loop } = fresh();
    const post: Action = { text: "Something unkind.", type: "post" };
    const reply: Action = { ...post, to: "sam", type: "reply" };
    const refused = scripted([post, reply], "Just because.", unfit);
    const allowed = scripted([post]);
    const not = await beat(world, loop, refused.mind, START);
    const done = await beat(world, loop, allowed.mind, START);

    expect(refused.results).toMatchObject([{ ok: false }, { ok: false }]);
    expect(not.world.creature.activity.kind).toBe("idle");
    expect(allowed.results[0]).toMatchObject({ ok: true });
    expect(done.world.creature.activity.kind).toBe("posting");
  });

  it("keeps a thought that fails it to Bigfish", async () => {
    const { world, loop } = fresh();
    const { mind } = scripted([], "Something unkind.", unfit);

    const next = await beat(
      world,
      { ...loop, thought: "Before." },
      mind,
      START
    );

    expect(next.loop.thought).toBeNull();
  });

  it("takes the last thought down on a turn with nothing to say", async () => {
    const { world, loop } = fresh();

    const next = await beat(
      world,
      { ...loop, thought: "Before." },
      quiet,
      START
    );

    expect(next.turn).toMatchObject({ ok: true, thought: null });
    expect(next.loop.thought).toBeNull();
  });

  it("treats a check that cannot be made as one that failed", async () => {
    const { world, loop } = fresh();
    const { mind, results } = scripted([hello], "Just because.", down);
    const next = await beat(world, loop, mind, START);

    expect(results[0]).toMatchObject({ ok: false });
    expect(next.world.said).toBeNull();
    expect(next.loop.thought).toBeNull();
  });

  it("checks only what will be shown", async () => {
    const { world, loop } = fresh();
    const checked: string[] = [];

    const noting: Moderate = (text) => {
      checked.push(text);

      return Promise.resolve(true);
    };

    const { mind } = scripted(
      [{ place: "patch", type: "go_to" }],
      "Off I go.",
      noting
    );

    await beat(world, loop, mind, START);

    expect(checked).toStrictEqual(["Off I go."]);
  });
});

describe("what the world allows and the server cannot do", () => {
  const post: Action = { text: "The tide is out.", type: "post" };

  it("is asked of the server once the world has said yes, and goes ahead if nothing bars it", async () => {
    const { world, loop } = fresh();
    const { mind, results } = scripted([post]);
    const asked: [Action, number][] = [];

    const next = await beat(world, loop, mind, START, {
      barred: (action, at) => {
        asked.push([action, at]);

        return null;
      },
    });

    expect(asked).toStrictEqual([[post, START]]);
    expect(results[0]).toMatchObject({ ok: true });
    expect(next.world.creature.activity.kind).toBe("posting");
    expect(next.turn).toMatchObject({ accepted: true });
  });

  it("is turned down in the server's words, and leaves the world as it was", async () => {
    const { world, loop } = fresh();
    const { mind, results } = scripted([post]);

    const next = await beat(world, loop, mind, START, {
      barred: () => "Your phone cannot reach X just now.",
    });

    expect(results).toStrictEqual([
      { ok: false, reason: "Your phone cannot reach X just now." },
    ]);
    expect(next.world.creature.activity.kind).toBe("idle");
    expect(next.world.cooldowns).toStrictEqual(world.cooldowns);
    expect(next.events).toHaveLength(0);
    expect(next.turn).toMatchObject({ accepted: false, ok: true });
  });

  it("is not asked of the server when the world has already said no", async () => {
    const { world, loop } = fresh();
    const { mind, results } = scripted([{ ...post, text: "See pikku.world" }]);
    let asked = 0;

    const next = await beat(world, loop, mind, START, {
      barred: () => {
        asked += 1;

        return "The server was asked.";
      },
    });

    expect(asked).toBe(0);
    expect(results[0]).toMatchObject({
      ok: false,
      reason: expect.stringContaining("A post cannot carry a web address"),
    });
    expect(next.events.map((event) => event.kind)).toStrictEqual(["refused"]);
  });
});

describe("saving progress", () => {
  const toPatch: Action = { place: "patch", type: "go_to" };

  it("saves the turn as begun, then the action, then how it ended", async () => {
    const { world, loop } = fresh();
    const { progress, steps } = remembering();
    const { mind } = scripted([toPatch]);
    await beat(world, loop, mind, START, { progress });

    expect(steps).toHaveLength(3);
    expect(steps[0]).toMatchObject({
      done: null,
      loop: { pending: { action: null, attempts: 1, heartbeat: 1 }, turns: 1 },
      turn: null,
    });
    expect(steps[1]?.loop.pending).toMatchObject({ action: "go_to patch" });
    expect(steps[2]).toMatchObject({
      loop: { pending: null },
      turn: { ok: true },
    });
  });

  it("saves an action together with the world it left behind", async () => {
    const { world, loop } = fresh();
    const { progress, steps } = remembering();
    const { mind } = scripted([toPatch]);
    await beat(world, loop, mind, START, { progress });

    expect(steps[1]?.done).toStrictEqual({
      action: toPatch,
      at: START,
      callId: "test-1",
      heartbeat: 1,
      result: { ok: true, summary: "正往绿荫地走去." },
    });
    expect(steps[1]?.world.creature.activity.kind).toBe("walking");
  });

  it("gives each thing that happened to exactly one step", async () => {
    const { world, loop } = fresh();
    const { progress, steps } = remembering();

    const { mind } = scripted([
      { text: "Morning!", type: "say" },
      { text: "Still morning!", type: "say" },
    ]);

    const next = await beat(world, loop, mind, START, { progress });

    expect(steps.flatMap((step) => step.events)).toStrictEqual(next.events);
    expect(next.events).toHaveLength(1);
  });

  it("saves a heartbeat that never reaches the mind as one step", async () => {
    const bedtime = START + AWAKE_MS;
    const { world, loop } = fresh(bedtime);
    const { progress, steps } = remembering();
    const { mind } = scripted([]);
    await beat(world, loop, mind, bedtime, { progress });

    expect(steps).toHaveLength(1);
    expect(steps[0]?.world.creature.activity.kind).toBe("sleeping");
  });
});

describe("a restart part-way through a turn", () => {
  const toPatch: Action = { place: "patch", type: "go_to" };

  /** Runs a turn as far as its action, as if the server stopped there. */
  const interrupted = async () => {
    const { world, loop } = fresh();
    const { progress, steps } = remembering();
    const { mind } = scripted([toPatch]);
    await beat(world, loop, mind, START, { progress });
    const [, acted] = steps;

    if (!acted) {
      throw new Error("The turn never acted.");
    }

    return { acted, progress };
  };

  it("picks the same turn up instead of starting another", async () => {
    const { acted, progress } = await interrupted();
    const { mind, seen } = scripted([toPatch]);
    const later = START + 2 * SECOND;
    const next = await beat(acted.world, acted.loop, mind, later, { progress });

    expect(seen[0]?.heartbeat).toBe(1);
    expect(next.loop).toMatchObject({ pending: null, turns: 1 });
    expect(next.turn).toMatchObject({ action: "go_to patch", heartbeat: 1 });
  });

  it("keeps what the turn had already said", async () => {
    const hello: Action = { text: "Hello there!", type: "say" };
    const { world, loop } = fresh();
    const { progress, steps } = remembering();
    await beat(world, loop, scripted([hello]).mind, START, { progress });
    const [, acted] = steps;

    if (!acted) {
      throw new Error("The turn never acted.");
    }

    const next = await beat(
      acted.world,
      acted.loop,
      scripted([hello]).mind,
      START + 2 * SECOND,
      { progress }
    );

    expect(acted.loop.pending).not.toBeNull();
    expect(next.world.said).toStrictEqual({ at: START, text: "Hello there!" });
    expect(next.events).toHaveLength(0);
  });

  it("does not carry the action out a second time", async () => {
    const { acted, progress } = await interrupted();
    const { mind, results } = scripted([toPatch]);
    const later = START + 2 * SECOND;
    const next = await beat(acted.world, acted.loop, mind, later, { progress });

    // The same answer as the first time, and the same walk, not a new one.
    expect(results[0]).toStrictEqual(acted.done?.result);
    expect(next.world.creature.activity).toStrictEqual(
      acted.world.creature.activity
    );
    expect(next.events).toHaveLength(0);
  });

  it("does not let the turn do a second, different thing", async () => {
    const { acted, progress } = await interrupted();
    const results: ActionResult[] = [];

    const mind: Mind = {
      moderate: trustWords,
      takeTurn: async (_observation, act) => {
        results.push(await act({ action: { type: "inspect" }, id: "other" }));

        return { thought: null };
      },
    };

    await beat(acted.world, acted.loop, mind, START + 2 * SECOND, { progress });

    expect(results[0]).toMatchObject({ ok: false });
  });

  it("gives up on a turn that keeps being interrupted", async () => {
    const { acted, progress } = await interrupted();
    const { mind, seen } = scripted([toPatch]);
    const { pending } = acted.loop;

    if (pending === null) {
      throw new Error("No turn was left unfinished.");
    }

    const next = await beat(
      acted.world,
      { ...acted.loop, pending: { ...pending, attempts: 3 } },
      mind,
      START + 2 * SECOND,
      { progress }
    );

    expect(seen).toHaveLength(0);
    expect(next.loop).toMatchObject({ failures: 1, pending: null });
    expect(next.turn).toMatchObject({ ok: false });
  });
});

/** A mind that thinks for a while, then tries to act. */
const slow = (ms: number) => {
  const results: ActionResult[] = [];
  const signals: (AbortSignal | undefined)[] = [];

  const mind: Mind = {
    moderate: trustWords,
    takeTurn: async (_observation, act, signal) => {
      signals.push(signal);
      await sleep(ms);
      results.push(await act({ action: { type: "inspect" }, id: "slow-1" }));

      return { thought: "Sorry, miles away." };
    },
  };

  return { mind, results, signals };
};

describe("a turn that takes too long", () => {
  it("counts as a blank moment", async () => {
    const { world, loop } = fresh();
    const { mind } = slow(200);
    const signal = AbortSignal.timeout(10);
    const next = await beat(world, loop, mind, START, { signal });

    expect(next.turn).toMatchObject({
      error: "The turn took too long.",
      ok: false,
    });
    expect(next.loop).toMatchObject({ failures: 1, pending: null });
    expect(next.loop.thought).toBeNull();
  });

  it("ignores whatever the mind does afterwards", async () => {
    const { world, loop } = fresh();
    const { progress, steps } = remembering();
    const { mind, results } = slow(40);
    const signal = AbortSignal.timeout(5);
    const next = await beat(world, loop, mind, START, { progress, signal });
    const saved = steps.length;
    await sleep(80);

    expect(results).toStrictEqual([
      { ok: false, reason: "That turn is over." },
    ]);
    expect(steps).toHaveLength(saved);
    expect(next.world.creature.activity.kind).toBe("idle");
  });

  it("does nothing more if its time runs out while its words are checked", async () => {
    const { world, loop } = fresh();
    const { progress, steps } = remembering();

    const { mind, results } = scripted(
      [{ text: "Hello.", type: "say" }],
      "Just because.",
      unhurried
    );

    const signal = AbortSignal.timeout(5);
    const next = await beat(world, loop, mind, START, { progress, signal });
    const saved = steps.length;
    await sleep(80);

    expect(next.turn).toMatchObject({
      error: "The turn took too long.",
      ok: false,
    });
    expect(results).toStrictEqual([
      { ok: false, reason: "That turn is over." },
    ]);
    expect(steps).toHaveLength(saved);
    expect(steps.at(-1)?.loop).toMatchObject({ failures: 1, pending: null });
    expect(next.world.said).toBeNull();
  });

  it("is given up on at once if its time was up before it began", async () => {
    const { world, loop } = fresh();
    const { mind, signals } = slow(20);
    const signal = AbortSignal.abort();
    const next = await beat(world, loop, mind, START, { signal });

    expect(signals).toStrictEqual([signal]);
    expect(next.turn).toMatchObject({
      error: "The turn took too long.",
      ok: false,
    });
    expect(next.loop).toMatchObject({ failures: 1, pending: null });
  });

  it("says why the mind failed, if it failed with time to spare", async () => {
    const { world, loop } = fresh();

    const failing: Mind = {
      moderate: trustWords,
      takeTurn: () => Promise.reject(new TurnError("The line went dead.")),
    };

    const signal = AbortSignal.timeout(1000);
    const next = await beat(world, loop, failing, START, { signal });

    expect(next.turn).toMatchObject({
      error: "The line went dead.",
      ok: false,
    });
    expect(next.loop).toMatchObject({ failures: 1, pending: null });
  });

  it("tells the mind when its time is up", async () => {
    const { world, loop } = fresh();
    const { mind, signals } = slow(1);
    const signal = AbortSignal.timeout(1000);
    const next = await beat(world, loop, mind, START, { signal });

    expect(signals).toStrictEqual([signal]);
    expect(next.turn).toMatchObject({ action: "inspect", ok: true });
  });
});

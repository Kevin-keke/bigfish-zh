import { describe, expect, it } from "bun:test";

import { USES } from "../../src/world/activities.ts";
import {
  AWAKE_MS,
  DAY_MS,
  HOUR,
  MINUTE,
  SECOND,
  SLEEP_MS,
  dayStartAt,
} from "../../src/world/clock.ts";
import type { Creature } from "../../src/world/creature.ts";
import {
  SUCCESS_LIFT,
  advanceCreature,
  dayBeganAt,
  dayNumber,
  poseAt,
} from "../../src/world/creature.ts";
import { LANDMARKS } from "../../src/world/landmarks.ts";
import { PLACES, findRoute, routeDuration } from "../../src/world/map.ts";
import { NEED_IDS } from "../../src/world/needs.ts";

const SEED = 7;

/** A morning, as Bigfish wakes. */
const START = dayStartAt(100 * DAY_MS);

const idleAt = (overrides: Partial<Creature> = {}): Creature => ({
  activity: { endsAt: null, kind: "idle", placeId: "hollow", startedAt: START },
  at: START,
  bornAt: START,
  moodBump: 0,
  needs: { belly: 0.8, comfort: 0.8, social: 0.8, curiosity: 0.8, rest: 0.8 },
  ...overrides,
});

const walking = (): Creature => {
  const route = findRoute("hollow", "lookout");

  return idleAt({
    activity: {
      endsAt: START + routeDuration(route),
      kind: "walking",
      placeId: "hollow",
      route,
      startedAt: START,
    },
  });
};

describe("creature", () => {
  it("lets every need run down while idle", () => {
    const later = START + 30 * MINUTE;
    const { creature } = advanceCreature(idleAt(), later, SEED);

    for (const id of NEED_IDS) {
      expect(creature.needs[id]).toBeLessThan(0.8);
      expect(creature.needs[id]).toBeGreaterThan(0.6);
    }

    expect(creature.at).toBe(later);
  });

  it("never lets a need drop below empty", () => {
    const { creature } = advanceCreature(idleAt(), START + 10 * DAY_MS, SEED);

    for (const id of NEED_IDS) {
      expect(creature.needs[id]).toBe(0);
    }
  });

  it("gives the same answer in one step as in many", () => {
    const end = START + 3 * DAY_MS;
    const once = advanceCreature(walking(), end, SEED).creature;
    let stepped = walking();

    for (let at = START; at <= end; at += 97 * SECOND) {
      stepped = advanceCreature(stepped, at, SEED).creature;
    }

    stepped = advanceCreature(stepped, end, SEED).creature;

    for (const id of NEED_IDS) {
      expect(stepped.needs[id]).toBeCloseTo(once.needs[id], 9);
    }

    expect(stepped.activity).toStrictEqual(once.activity);
  });

  it("leaves a creature untouched when asked about the past", () => {
    const creature = idleAt();
    expect(
      advanceCreature(creature, START - MINUTE, SEED).creature
    ).toStrictEqual(creature);
  });

  it("finishes a walk at the destination", () => {
    const start = walking();
    const arrival = start.activity.endsAt ?? 0;
    const before = advanceCreature(start, arrival - 1, SEED);
    expect(before.finished).toHaveLength(0);
    expect(before.creature.activity.kind).toBe("walking");

    const after = advanceCreature(start, arrival, SEED);
    expect(after.finished.map((activity) => activity.kind)).toStrictEqual([
      "walking",
    ]);
    expect(after.creature.activity).toStrictEqual({
      endsAt: null,
      kind: "idle",
      placeId: "lookout",
      startedAt: arrival,
    });
  });

  it("finishes an activity that ends at this very moment", () => {
    const start = walking();
    const arrival = start.activity.endsAt ?? 0;
    const arrived = advanceCreature({ ...start, at: arrival }, arrival, SEED);
    expect(arrived.creature.activity.kind).toBe("idle");
  });

  it("moves along the track while walking", () => {
    const start = walking();
    const arrival = start.activity.endsAt ?? 0;
    const midway = poseAt(start, (START + arrival) / 2);
    expect(midway.moving).toBeTruthy();
    expect(midway.x).toBeGreaterThan(PLACES.hollow.x);
    expect(midway.x).toBeLessThan(PLACES.lookout.x);
    expect(midway.facing).toBe(1);

    const there = poseAt(start, arrival);
    expect(there).toMatchObject({
      moving: false,
      x: PLACES.lookout.x,
      y: PLACES.lookout.y,
    });
  });

  it("stands out at a landmark, off the track, while Bigfish is there", () => {
    const out = idleAt({
      activity: {
        endsAt: null,
        kind: "idle",
        landmark: "cairn",
        placeId: "lookout",
        startedAt: START,
      },
    });

    const there = poseAt(out, START);

    expect(there).toStrictEqual({
      facing: 1,
      moving: false,
      x: LANDMARKS.cairn.x,
      y: LANDMARKS.cairn.y,
    });
    expect(there).not.toMatchObject({
      x: PLACES.lookout.x,
      y: PLACES.lookout.y,
    });
  });

  it("lifts mood when something rewarding is finished", () => {
    const eating = idleAt({
      activity: {
        endsAt: START + USES.eat.seconds * SECOND,
        kind: "eat",
        placeId: "patch",
        rewarding: true,
        startedAt: START,
      },
    });

    const { creature } = advanceCreature(
      eating,
      START + USES.eat.seconds * SECOND,
      SEED
    );

    expect(creature.moodBump).toBeCloseTo(SUCCESS_LIFT);
    expect(creature.needs.belly).toBeGreaterThan(0.8);
  });

  it("lets a mood bump fade back to nothing", () => {
    const upset = idleAt({ moodBump: -0.28 });
    const soon = advanceCreature(upset, START + 30 * SECOND, SEED).creature;
    expect(soon.moodBump).toBeGreaterThan(-0.28);
    expect(soon.moodBump).toBeLessThan(0);
    const later = advanceCreature(upset, START + 30 * MINUTE, SEED).creature;
    expect(later.moodBump).toBe(0);
  });

  it("restores rest in a half-hour sleep", () => {
    const asleep = idleAt({
      activity: {
        endsAt: START + SLEEP_MS,
        kind: "sleeping",
        placeId: "hollow",
        startedAt: START,
      },
      needs: {
        belly: 0.6,
        comfort: 0.5,
        social: 0.5,
        curiosity: 0.5,
        rest: 0.5,
      },
    });

    const { creature, finished } = advanceCreature(
      asleep,
      START + SLEEP_MS,
      SEED
    );

    expect(creature.needs.rest).toBe(1);
    expect(creature.needs.comfort).toBeCloseTo(0.75);
    expect(creature.needs.social).toBe(0.5);
    expect(creature.needs.belly).toBeGreaterThan(0.58);
    expect(finished.map((activity) => activity.kind)).toStrictEqual([
      "sleeping",
    ]);
  });

  it("gets back in each sleep more rest than the time up before it took", () => {
    const sleepAt = START + AWAKE_MS;
    const rested = { belly: 1, comfort: 1, social: 1, curiosity: 1, rest: 1 };
    const up = idleAt({ needs: rested });
    const tired = advanceCreature(up, sleepAt, SEED).creature;

    const asleep: Creature = {
      ...tired,
      activity: {
        endsAt: sleepAt + SLEEP_MS,
        kind: "sleeping",
        placeId: "hollow",
        startedAt: sleepAt,
      },
    };

    // Ten minutes late to bed, and so only twenty minutes asleep.
    const late: Creature = {
      ...asleep,
      activity: { ...asleep.activity, startedAt: sleepAt + 10 * MINUTE },
      at: sleepAt + 10 * MINUTE,
    };

    const woken = advanceCreature(asleep, sleepAt + SLEEP_MS, SEED).creature;
    const wokenLate = advanceCreature(late, sleepAt + SLEEP_MS, SEED).creature;

    // Rest never gets as far as half way, where it would start to weigh.
    expect(tired.needs.rest).toBeGreaterThan(0.7);
    expect(woken.needs.rest).toBe(1);
    expect(wokenLate.needs.rest).toBe(1);
  });

  it("counts the days of Bigfish's life from one", () => {
    const creature = idleAt();
    expect(dayNumber(creature, START)).toBe(1);
    expect(dayNumber(creature, START + DAY_MS)).toBe(2);
  });

  it("knows when each day of Bigfish's life began", () => {
    // Born in the afternoon, part of the way through a day.
    const creature = idleAt({ bornAt: START + 9 * HOUR });

    expect(dayNumber(creature, START + 9 * HOUR)).toBe(1);
    expect(dayBeganAt(creature, 1)).toBe(START);
    expect(dayBeganAt(creature, 3)).toBe(START + 2 * DAY_MS);
    expect(dayNumber(creature, dayBeganAt(creature, 3))).toBe(3);
  });
});

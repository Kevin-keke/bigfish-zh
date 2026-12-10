import { describe, expect, it } from "bun:test";

import { DAY_MS, HOUR, dayStartAt } from "../../src/world/clock.ts";
import type { Creature } from "../../src/world/creature.ts";
import { REFUSAL_HIT, SUCCESS_LIFT } from "../../src/world/creature.ts";
import { RESTING_MOOD, energyOf, moodOf } from "../../src/world/feelings.ts";
import type { Needs } from "../../src/world/needs.ts";

/** A morning, as Bigfish wakes. */
const START = dayStartAt(100 * DAY_MS);

const content: Needs = {
  belly: 1,
  comfort: 1,
  social: 1,
  curiosity: 1,
  rest: 1,
};

const creatureWith = (
  needs: Partial<Needs>,
  moodBump = 0,
  at = START
): Creature => ({
  activity: { endsAt: null, kind: "idle", placeId: "hollow", startedAt: at },
  at,
  bornAt: START,
  moodBump,
  needs: { ...content, ...needs },
});

describe("feelings", () => {
  it("rests at a sunny mood when every need is met", () => {
    expect(moodOf(creatureWith({}))).toBe(RESTING_MOOD);
  });

  it("ignores a need until it is half empty", () => {
    expect(moodOf(creatureWith({ belly: 0.5 }))).toBe(RESTING_MOOD);
    expect(moodOf(creatureWith({ belly: 0.4 }))).toBeLessThan(RESTING_MOOD);
  });

  it("sinks as needs go unmet", () => {
    const hungry = moodOf(creatureWith({ belly: 0 }));
    const hungryAndLonely = moodOf(creatureWith({ belly: 0, social: 0 }));
    expect(hungry).toBeLessThan(RESTING_MOOD);
    expect(hungryAndLonely).toBeLessThan(hungry);
    expect(
      moodOf(
        creatureWith({
          belly: 0,
          comfort: 0,
          social: 0,
          curiosity: 0,
          rest: 0,
        })
      )
    ).toBe(-1);
  });

  it("is hit seven times harder by a refusal than a success lifts it", () => {
    const lift = moodOf(creatureWith({}, SUCCESS_LIFT)) - RESTING_MOOD;
    const hit = RESTING_MOOD - moodOf(creatureWith({}, -REFUSAL_HIT));
    expect(hit / lift).toBeCloseTo(7);
  });

  it("has more energy when rested, and more again after dark", () => {
    const morning = START + 2 * HOUR;
    const night = START + 15 * HOUR;
    expect(energyOf(creatureWith({ rest: 0.9 }, 0, morning))).toBeGreaterThan(
      energyOf(creatureWith({ rest: 0.3 }, 0, morning))
    );
    expect(energyOf(creatureWith({ rest: 0.5 }, 0, night))).toBeGreaterThan(
      energyOf(creatureWith({ rest: 0.5 }, 0, morning))
    );
  });
});

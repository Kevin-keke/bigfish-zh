import { describe, expect, it } from "bun:test";

import { follow } from "../../../src/client/scene/follow.ts";
import type { Drawn } from "../../../src/client/scene/follow.ts";
import type { Staged } from "../../../src/client/scene/staging.ts";
import { WALK_SPEED } from "../../../src/world/map.ts";

const FRAME = 16;

const sat: Staged = {
  at: { x: 130, y: 100 },
  heading: 1,
  kind: "waiting",
  stance: "standing",
};

/** Follows a staging that holds still, frame by frame, until Bigfish is there. */
const framesToReach = (from: Drawn, staged: Staged): number => {
  let drawn = from;

  for (let frame = 1; frame < 10_000; frame += 1) {
    const when = drawn.when + FRAME;
    const next = follow(drawn, staged, when);

    if (next === staged) {
      return frame;
    }

    drawn = { at: next.at, when };
  }

  return Infinity;
};

describe("making a walk of a jump", () => {
  it("puts Bigfish where the staging says on the first frame", () => {
    expect(follow(null, sat, 5000)).toBe(sat);
  });

  it("leaves a walk alone, which moves no further than a step a frame", () => {
    const step = (WALK_SPEED * FRAME) / 1000;

    const walking: Staged = {
      at: { x: 100 + step, y: 100 },
      heading: 0,
      kind: "walking",
      stance: "walking",
    };

    expect(follow({ at: { x: 100, y: 100 }, when: 0 }, walking, FRAME)).toBe(
      walking
    );
  });

  it("walks towards a spot that is suddenly somewhere else", () => {
    const next = follow({ at: { x: 100, y: 100 }, when: 0 }, sat, FRAME);

    expect(next.stance).toBe("walking");
    expect(next.kind).toBe("waiting");
    expect(next.heading).toBeCloseTo(0);
    expect(next.at.x).toBeGreaterThan(100);
    expect(next.at.x).toBeLessThan(100.5);
  });

  it("gets there a little sooner than a walk would, and then sits", () => {
    const frames = framesToReach({ at: { x: 100, y: 100 }, when: 0 }, sat);
    const walk = (30 / WALK_SPEED) * (1000 / FRAME);

    expect(frames).toBeLessThan(walk);
    expect(frames).toBeGreaterThan(walk / 2);
  });

  it("does not walk a gap that is too wide, or one left too long", () => {
    const far = { at: { x: 400, y: 100 }, when: 0 };
    const stale = { at: { x: 100, y: 100 }, when: 0 };

    expect(follow(far, sat, FRAME)).toBe(sat);
    expect(follow(stale, sat, 60_000)).toBe(sat);
    expect(follow({ ...stale, when: 9000 }, sat, 5000)).toBe(sat);
  });
});

import type { Point } from "../../world/map.ts";
import { WALK_SPEED } from "../../world/map.ts";
import type { Staged } from "./staging.ts";

/**
 * Makes a walk of a jump. The staging says where Bigfish should be at each
 * moment, and nearly always that moves at a walk. It jumps when something
 * happens that it could not see coming: a sit is cut short, a thing with
 * no set end is over, or the rain starts. Whoever is watching then sees
 * Bigfish walk the gap, and not skip it. None of this is the world's, and nothing is kept between
 * frames but where Bigfish was drawn last.
 */

/** Where Bigfish was drawn, and when, in the world's milliseconds. */
export interface Drawn {
  at: Point;
  when: number;
}

const MS_PER_SECOND = 1000;

/** How much faster than a walk Bigfish goes to close a gap. */
const HURRY = 1.6;

/** A gap wider than this, in map units, is not walked: Bigfish is put there. */
const TOO_FAR = 80;

/** Nor is one left longer than this, in the world's milliseconds. */
const TOO_LONG = 20_000;

/**
 * Where to draw Bigfish now, given where the staging has it and where it was
 * drawn last: at the staged spot if that is within a step, and otherwise a
 * step nearer to it, walking.
 */
export const follow = (
  last: Drawn | null,
  staged: Staged,
  now: number
): Staged => {
  if (!last) {
    return staged;
  }

  const since = now - last.when;
  const gap = Math.hypot(staged.at.x - last.at.x, staged.at.y - last.at.y);
  const step = (HURRY * WALK_SPEED * since) / MS_PER_SECOND;

  if (since < 0 || since > TOO_LONG || gap > TOO_FAR || gap <= step) {
    return staged;
  }

  const share = step / gap;

  return {
    at: {
      x: last.at.x + (staged.at.x - last.at.x) * share,
      y: last.at.y + (staged.at.y - last.at.y) * share,
    },
    heading: Math.atan2(staged.at.y - last.at.y, staged.at.x - last.at.x),
    kind: staged.kind,
    stance: "walking",
  };
};

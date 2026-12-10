import { describe, expect, it } from "bun:test";

import {
  BED_AT,
  BED_RADIUS,
  BED_RINGS,
  bedLiftAt,
} from "../../../src/client/scene/bed.ts";
import { METRES_PER_UNIT } from "../../../src/client/scene/island.ts";
import { SPOTS } from "../../../src/client/scene/layout.ts";
import { PLACES } from "../../../src/world/map.ts";

/** How high the plump rim of the cushion stands, in metres. */
const CREST = Math.max(...BED_RINGS.map(([, height]) => height));

/** How far out the rim's crest is, in metres. */
const CREST_OUT =
  BED_RADIUS * (BED_RINGS.find(([, height]) => height === CREST)?.[0] ?? 0);

describe("Bigfish's bed", () => {
  it("leaves the ground alone away from the cushion", () => {
    expect(bedLiftAt(BED_RADIUS + 1)).toBe(0);
    expect(bedLiftAt(40)).toBe(0);
  });

  it("holds Bigfish up in the middle, down inside its rim", () => {
    expect(bedLiftAt(0)).toBeGreaterThan(0.1);
    expect(bedLiftAt(0)).toBeLessThan(CREST);
    expect(bedLiftAt(0)).toBeLessThan(bedLiftAt(CREST_OUT));
  });

  it("is stepped up onto and not jumped onto", () => {
    let steepest = 0;

    for (let out = 0; out < BED_RADIUS + 1; out += 0.01) {
      steepest = Math.max(
        steepest,
        Math.abs(bedLiftAt(out + 0.01) - bedLiftAt(out))
      );
    }

    expect(steepest).toBeLessThan(0.01);
  });

  it("has Bigfish lie in the middle of it", () => {
    const spot = SPOTS.sleeping?.at ?? PLACES.hollow;

    const off =
      Math.hypot(spot.x - BED_AT.x, spot.y - BED_AT.y) * METRES_PER_UNIT;

    expect(off).toBeLessThan(BED_RADIUS / 3);
    expect(SPOTS.nap).toStrictEqual(SPOTS.sleeping);
  });
});

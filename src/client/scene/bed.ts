import type { Point } from "../../world/map.ts";
import { BED } from "./island.ts";
import { mix } from "./maths.ts";

/**
 * Bigfish's bed in the Hollow: a round cushion, plump round its rim and
 * buttoned down in the middle. Its measure is kept here, apart from the
 * building of it, because the ground needs it too: Bigfish lies on the
 * cushion, and not on the earth under it.
 */

/** The middle of the cushion, on the map. */
export const BED_AT: Point = { x: BED.x, y: BED.y + 2 };

/** How far the cushion reaches from its middle, in metres. */
export const BED_RADIUS = 1.12;

/**
 * One ring of the cushion: how far out it is, as a share of the radius, and
 * how high off the ground, in metres.
 */
export type BedRing = readonly [reach: number, height: number];

/**
 * The cushion from the ground up and in: its dark underside, the band round
 * its side, the piping at its seam, the plump rim, the dip where it is
 * buttoned down, and the edge of the button.
 */
export const BED_RINGS: readonly BedRing[] = [
  [0.94, -0.12],
  [0.985, 0.03],
  [1, 0.13],
  [0.985, 0.23],
  [0.97, 0.265],
  [0.88, 0.35],
  [0.72, 0.39],
  [0.55, 0.32],
  [0.38, 0.215],
  [0.26, 0.25],
];

/** The ring its top begins at. The rings before it are its side. */
export const BED_SEAM = 4;

/** How high the middle of the button is. */
export const BED_MIDDLE = 0.275;

/** How far Bigfish sinks into the cushion, in metres. */
const SINK = 0.07;

/** How far out from the cushion Bigfish begins to step up onto it. */
const STEP = 0.35;

/** How high Bigfish is held at each reach, from out on the ground inwards. */
const HELD: readonly BedRing[] = [
  [1 + STEP / BED_RADIUS, 0],
  ...BED_RINGS.slice(BED_SEAM + 1).map(([reach, height]): BedRing => [
    reach,
    height - SINK,
  ]),
  [0, BED_MIDDLE - SINK],
];

/**
 * How high the cushion holds Bigfish off the ground, at a distance from its
 * middle in metres: nothing out on the ground, a step up over its edge, and
 * then its own top, less how far a capybara sinks into it.
 */
export const bedLiftAt = (distance: number): number => {
  const reach = distance / BED_RADIUS;

  for (const [index, [outer, lift]] of HELD.entries()) {
    const next = HELD[index + 1];

    if (next && reach <= outer && reach >= next[0]) {
      return mix(lift, next[1], (outer - reach) / (outer - next[0]));
    }
  }

  return 0;
};

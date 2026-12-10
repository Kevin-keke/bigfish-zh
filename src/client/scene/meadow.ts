import type { Point } from "../../world/map.ts";
import { MAP_HEIGHT, MAP_WIDTH, PLACES, PLACE_IDS } from "../../world/map.ts";
import {
  TRACK_HALF_WIDTH,
  coveShare,
  inlandOf,
  nearestOnTracks,
} from "./ground.ts";
import { HILL, BED, ORCHARD, PATCH, POOL, reachIn } from "./island.ts";
import type { Oval } from "./island.ts";
import {
  COVERS,
  HEARTH_AT,
  SHED,
  CAFE,
  STANDS,
  clearOf,
  outsideHaunts,
} from "./layout.ts";
import { clamp, mix, smoothstep } from "./maths.ts";
import { patchy } from "./noise.ts";

/**
 * Where things grow. The island is limestone with a thin skin of soil: grass
 * takes hold in patches, thickest where there is water, and leaves the
 * tracks, the sand, the shore and the places Bigfish stands bare. Everything
 * that is planted or coloured by how green the ground is asks here.
 */

/** How far a point is from the edge of an oval, in map units, or 0 inside. */
const outsideOf = (oval: Oval, point: Point): number => {
  const reach = reachIn(oval, point);

  return reach <= 1 ? 0 : (reach - 1) * Math.min(oval.radiusX, oval.radiusY);
};

/** How far the water's help reaches from each wet place, in map units. */
const WET_REACH = 70;
const WET: readonly Oval[] = [POOL, PATCH, BED];

/** How well watered a point is, from 0 to 1: most by the pool. */
export const wetAt = (point: Point): number => {
  let wet = 0;

  for (const oval of WET) {
    wet = Math.max(wet, 1 - smoothstep(outsideOf(oval, point) / WET_REACH));
  }

  return wet;
};

/** How much more grows in the orchard, and how far out it tails off. */
const TENDED = 0.62;
const TENDED_REACH = 24;

/** How much of the orchard's keeping a point has, from 0 to 1. */
const tendedAt = (point: Point): number =>
  1 - smoothstep(outsideOf(ORCHARD, point) / TENDED_REACH);

/** How far a point is outside the nearest cover, or 0 under one. */
export const clearOfCovers = (point: Point): number => {
  let least = Number.POSITIVE_INFINITY;

  for (const cover of COVERS) {
    least = Math.min(least, clearOf(cover, point));
  }

  return least;
};

/** How far out from a cover the ground is bare, and how it eases in. */
const COVER_BARE = 2;
const COVER_EASE = 7;

/** How far from each place, and each spot, the ground is kept bare. */
const PLACE_BARE = 8;
const PLACE_EASE = 12;
const SPOT_BARE = 4;
const SPOT_EASE = 8;

/** How far from the fire at the Leafy Patch nothing grows. */
const HEARTH_BARE = 4;
const HEARTH_EASE = 5;

/** How much of the grass is left where animals live, and how it eases in. */
const GRAZED = 0.3;
const GRAZED_EASE = 9;

/** How much the animals have left of the grass at a point: 1 is all of it. */
const grazed = (point: Point): number =>
  mix(GRAZED, 1, smoothstep(outsideHaunts(point) / GRAZED_EASE));

/** How bare the ground is kept for Bigfish to stand on: 0 is bare. */
const trodden = (point: Point): number => {
  let share = 1;

  for (const id of PLACE_IDS) {
    const place = PLACES[id];
    const distance = Math.hypot(point.x - place.x, point.y - place.y);
    share = Math.min(share, smoothstep((distance - PLACE_BARE) / PLACE_EASE));
  }

  for (const { at } of STANDS) {
    const distance = Math.hypot(point.x - at.x, point.y - at.y);
    share = Math.min(share, smoothstep((distance - SPOT_BARE) / SPOT_EASE));
  }

  const hearth = Math.hypot(point.x - HEARTH_AT.x, point.y - HEARTH_AT.y);

  return Math.min(share, smoothstep((hearth - HEARTH_BARE) / HEARTH_EASE));
};

/** How big the patches of grass and of bare stone are, in map units. */
const PATCH_SIZE = 62;

/** The grass keeps this far back from the shore, and eases in over this. */
const SHORE_BARE = 7;
const SHORE_EASE = 24;

/** How far past a track's edge the ground is worn bare, and eases in. */
const TRACK_WORN = 1.5;
const TRACK_EASE = 9;

/** How much grows at a point, worked out in full. */
const grownAt = (point: Point): number => {
  const inland = inlandOf(point);

  if (inland < SHORE_BARE) {
    return 0;
  }

  const wet = wetAt(point);

  const cover = smoothstep(
    (patchy(point.x / PATCH_SIZE, point.y / PATCH_SIZE, 3) +
      wet * 0.4 +
      tendedAt(point) * TENDED -
      0.34) /
      0.3
  );

  if (cover === 0) {
    return 0;
  }

  const track = nearestOnTracks(point).distance;
  const built = Math.min(clearOf(SHED, point), clearOf(CAFE, point));
  const rocky = mix(0.4, 1, clamp(reachIn(HILL, point), 0, 1));

  return (
    cover *
    rocky *
    smoothstep((inland - SHORE_BARE) / SHORE_EASE) *
    smoothstep((track - TRACK_HALF_WIDTH - TRACK_WORN) / TRACK_EASE) *
    (1 - coveShare(point)) *
    smoothstep((built - 3) / 8) *
    smoothstep((clearOfCovers(point) - COVER_BARE) / COVER_EASE) *
    smoothstep((reachIn(POOL, point) - 1.22) / 0.3) *
    smoothstep((reachIn(BED, point) - 1.3) / 0.6) *
    trodden(point) *
    grazed(point)
  );
};

/** How far apart the meadow is worked out in full, in map units. */
const FIELD_STEP = 5;
const FIELD_COLUMNS = Math.ceil(MAP_WIDTH / FIELD_STEP) + 2;
const FIELD_ROWS = Math.ceil(MAP_HEIGHT / FIELD_STEP) + 2;

let field: Float32Array | null = null;

/**
 * The meadow, worked out once at points a little apart. It is asked about
 * tens of thousands of times, and changes slowly enough to fill in between.
 */
const fieldOf = (): Float32Array => {
  if (!field) {
    field = new Float32Array(FIELD_COLUMNS * FIELD_ROWS);

    for (let row = 0; row < FIELD_ROWS; row += 1) {
      for (let column = 0; column < FIELD_COLUMNS; column += 1) {
        field[row * FIELD_COLUMNS + column] = grownAt({
          x: column * FIELD_STEP,
          y: row * FIELD_STEP,
        });
      }
    }
  }

  return field;
};

/**
 * How much grows at a point on the map, from 0 for bare stone or sand to 1
 * for thick meadow.
 */
export const lushAt = (point: Point): number => {
  const across = clamp(point.x / FIELD_STEP, 0, FIELD_COLUMNS - 1.001);
  const down = clamp(point.y / FIELD_STEP, 0, FIELD_ROWS - 1.001);
  const column = Math.floor(across);
  const row = Math.floor(down);
  const values = fieldOf();

  const at = (c: number, r: number): number =>
    values[r * FIELD_COLUMNS + c] ?? 0;

  return mix(
    mix(at(column, row), at(column + 1, row), across - column),
    mix(at(column, row + 1), at(column + 1, row + 1), across - column),
    down - row
  );
};

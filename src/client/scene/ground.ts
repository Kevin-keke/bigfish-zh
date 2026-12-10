import type { Point } from "../../world/map.ts";
import {
  MAP_HEIGHT,
  MAP_WIDTH,
  PLACES,
  PLACE_IDS,
  TRACK_LINES,
} from "../../world/map.ts";
import { hashUnit } from "../../world/random.ts";
import { BED_AT, bedLiftAt } from "./bed.ts";
import {
  COVE,
  HILL,
  JETTY,
  METRES_PER_UNIT,
  BED,
  PATCH,
  POOL,
  SHORE,
  isOnJetty,
  reachIn,
  toGround,
  toMap,
} from "./island.ts";
import {
  SHED,
  SHELTER,
  CAFE,
  TOWEL_AT,
  clearOf,
  fromBuilding,
} from "./layout.ts";
import { mix, smoothstep } from "./maths.ts";
import { distanceToLine, isInside } from "./shapes.ts";

/**
 * How high the ground is. The island is a low limestone shelf: a lip at the
 * water's edge, a beach shelf, a bank up to the flat middle, and one hill
 * that climbs in ledges to the Lookout. The sea is at height zero, and every
 * height is in metres. Points are on the world's flat map.
 */

/** How far inland a point is, in map units. It is negative out at sea. */
export const inlandOf = (point: Point): number => {
  const distance = distanceToLine(SHORE, point, true);

  return isInside(SHORE, point) ? distance : -distance;
};

/**
 * How far the sea rises above its middle height at the highest of the
 * biggest tides, and falls below it at the lowest, in metres.
 */
export const TIDE_REACH = 0.4;

/** How deep the sea gets, and how far under the water the shore's foot is. */
const SEA_DEPTH = 5;
const SHORE_FOOT = -0.3;

const seabed = (out: number): number =>
  -Math.min(SEA_DEPTH, -SHORE_FOOT + out * 0.03 + out * out * 0.0004);

/** The lip, the beach shelf, the bank and the slow rise of the middle. */
const shelf = (inland: number): number =>
  SHORE_FOOT +
  0.8 * smoothstep(inland / 5) +
  0.25 * smoothstep((inland - 5) / 25) +
  0.75 * smoothstep((inland - 26) / 14) +
  0.5 * smoothstep((inland - 40) / 160);

/** The Cove's sand reaches further than the sand that shows, under the sea. */
const COVE_REACH = { radiusX: 96, radiusY: 74, x: COVE.x, y: COVE.y + 16 };

/** How much a point belongs to the Cove, from 0 to 1. */
export const coveShare = (point: Point): number =>
  1 - smoothstep((reachIn(COVE_REACH, point) - 0.6) / 0.5);

/** In the Cove the sand slopes into the water with no step at all. */
const coveSand = (inland: number): number =>
  Math.max(-SEA_DEPTH, inland * 0.022 - 0.02);

const HILL_HEIGHT = 6;

const hillRise = (point: Point): number =>
  HILL_HEIGHT * smoothstep(1 - reachIn(HILL, point));

/** The ground as it would be with no ledges, tracks or anything on it. */
const rolling = (point: Point): number => {
  const inland = inlandOf(point);
  const plain = inland < 0 ? seabed(-inland) : shelf(inland);
  const share = coveShare(point);
  const sloped = share > 0 ? mix(plain, coveSand(inland), share) : plain;

  return inland < 0 ? sloped : sloped + hillRise(point);
};

/** Above this the land is cut into ledges, each this high. */
const LEDGES_FROM = 1.7;
const LEDGE = 0.7;

/** The share of each ledge that is the climb up to the next. */
const LEDGE_RISER = 0.3;

const ledged = (height: number): number => {
  if (height <= LEDGES_FROM) {
    return height;
  }

  const steps = (height - LEDGES_FROM) / LEDGE;
  const whole = Math.floor(steps);
  const rise = smoothstep((steps - whole - (1 - LEDGE_RISER)) / LEDGE_RISER);

  return LEDGES_FROM + (whole + rise) * LEDGE;
};

interface Nearest {
  distance: number;
  at: Point;
}

const nearestOnSegment = (point: Point, a: Point, b: Point): Nearest => {
  const lengthSquared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;

  // A stretch with no length is only its start, and the sum over it nothing.
  const along =
    ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) /
    (lengthSquared || 1);

  const t = Math.min(1, Math.max(0, along));
  const at = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };

  return { at, distance: Math.hypot(point.x - at.x, point.y - at.y) };
};

/** The nearest point on any track, and how far off it is. */
export const nearestOnTracks = (point: Point): Nearest => {
  let nearest: Nearest = { at: point, distance: Infinity };

  for (const track of TRACK_LINES) {
    for (const [index, b] of track.points.entries()) {
      const a = track.points[index - 1];

      if (a) {
        const candidate = nearestOnSegment(point, a, b);

        if (candidate.distance < nearest.distance) {
          nearest = candidate;
        }
      }
    }
  }

  return nearest;
};

/** Half the width of a track, and how far its banks ease out, in map units. */
export const TRACK_HALF_WIDTH = 5;
const TRACK_BANK = 10;

/** How much a point is on a track, from 0 to 1, given how far off it is. */
export const trackShare = (distance: number): number =>
  1 - smoothstep((distance - TRACK_HALF_WIDTH) / TRACK_BANK);

/** A patch of ground levelled off: a place, or what stands at one. */
interface Pad extends Point {
  radius: number;
  /** How far out from its edge the levelling eases off. */
  ease: number;
}

const PLACE_PAD = { ease: 16, radius: 12 };

const PADS: readonly Pad[] = [
  ...PLACE_IDS.map((id) => ({
    ...PLACE_PAD,
    x: PLACES[id].x,
    y: PLACES[id].y,
  })),
  { ease: 14, radius: 24, x: SHED.at.x, y: SHED.at.y },
  { ease: 14, radius: 28, x: CAFE.at.x, y: CAFE.at.y },
  { ease: 18, radius: 40, x: POOL.x, y: POOL.y },
  { ease: 12, radius: 24, x: BED.x, y: BED.y },
  { ease: 12, radius: 38, x: PATCH.x, y: PATCH.y },
  { ease: 9, radius: 8, x: SHELTER.at.x, y: SHELTER.at.y },
  // The Cove's sand slopes to the sea, and a towel lies flat. The sand is
  // level for as far as the towel and the parasol's pole reach.
  { ease: 14, radius: 16, x: TOWEL_AT.x, y: TOWEL_AT.y },
];

const padShare = (pad: Pad, point: Point): number =>
  1 -
  smoothstep(
    (Math.hypot(point.x - pad.x, point.y - pad.y) - pad.radius) / pad.ease
  );

/** How high each pad sits, worked out once. */
const PAD_HEIGHTS: readonly number[] = PADS.map((pad) => rolling(pad));

/** How far below its rim the pool's bed lies, and how far its water. */
const POOL_DEPTH = 0.7;
const POOL_FREEBOARD = 0.14;

/** How high the water stands in the pool at the Soak. */
export const POOL_LEVEL = rolling(POOL) - POOL_FREEBOARD;

const poolDip = (point: Point): number =>
  POOL_DEPTH * smoothstep((1.1 - reachIn(POOL, point)) / 0.7);

/** Out at sea there is nothing on the bed, so the rest is skipped. */
const WELL_OFFSHORE = -24;

/** How high the ground is at a point on the map. */
export const heightAt = (point: Point): number => {
  const bare = rolling(point);

  if (inlandOf(point) < WELL_OFFSHORE) {
    return bare;
  }

  let height = ledged(bare);
  const track = nearestOnTracks(point);
  const onTrack = trackShare(track.distance);

  if (onTrack > 0) {
    height = mix(height, rolling(track.at), onTrack);
  }

  for (const [index, pad] of PADS.entries()) {
    const share = padShare(pad, point);

    if (share > 0) {
      height = mix(height, PAD_HEIGHTS[index] ?? height, share);
    }
  }

  return height - poolDip(point);
};

/** How finely the ground under the shelter's floor is looked over. */
const FLOOR_SAMPLES = 3;

/** How far out from the shelter's floor Bigfish begins to step up onto it. */
const FLOOR_STEP = 2.5;

/** How wide each square of the ground is before it is jostled, in metres. */
const CELL = 1.6;

/** How far past the map's edges the seabed runs, in metres. */
const MARGIN = 30;

/** How far a corner is jostled from its place, as a share of a square. */
const JOSTLE = 0.3;

const WEST = (-MAP_WIDTH / 2) * METRES_PER_UNIT - MARGIN;
const NORTH = (-MAP_HEIGHT / 2) * METRES_PER_UNIT - MARGIN;
const COLUMNS = Math.ceil((MAP_WIDTH * METRES_PER_UNIT + MARGIN * 2) / CELL);
const ROWS = Math.ceil((MAP_HEIGHT * METRES_PER_UNIT + MARGIN * 2) / CELL);

/** One corner of the ground's mesh. */
interface Corner {
  x: number;
  y: number;
  z: number;
}

type Triangle = readonly [Corner, Corner, Corner];

export interface Ground {
  /** Every triangle of the ground, for building its mesh. */
  triangles: readonly Triangle[];
  /** How high the ground is at a spot, in metres, on the mesh itself. */
  heightAt: (x: number, z: number) => number;
  /** How high Bigfish stands at a spot: on the ground, the jetty or the bed. */
  standingAt: (x: number, z: number) => number;
}

const cornerAt = (column: number, row: number): Corner => {
  const edge =
    column === 0 || row === 0 || column === COLUMNS || row === ROWS ? 0 : 1;

  const x =
    WEST + (column + (hashUnit(column, row) - 0.5) * 2 * JOSTLE * edge) * CELL;

  const z =
    NORTH +
    (row + (hashUnit(row + 7919, column) - 0.5) * 2 * JOSTLE * edge) * CELL;

  return { x, y: heightAt(toMap(x, z)), z };
};

/** Where a spot sits in a triangle, or null if it is outside it. */
const heightIn = ([a, b, c]: Triangle, x: number, z: number): number | null => {
  const whole = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
  const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / whole;
  const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / whole;
  const w = 1 - u - v;
  const SLACK = -1e-6;

  // A triangle with no area to it has nothing inside it.
  return whole === 0 || u < SLACK || v < SLACK || w < SLACK
    ? null
    : u * a.y + v * b.y + w * c.y;
};

/** Whether a triangle lies face up, and is not folded over by the jostling. */
const facesUp = ([a, b, c]: Triangle): boolean =>
  (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0;

/**
 * Lays the ground out as a mesh of triangles. Its corners are jostled so
 * that it reads as hand-cut facets, not as a grid.
 */
export const createGround = (): Ground => {
  const corners: Corner[] = [];

  for (let row = 0; row <= ROWS; row += 1) {
    for (let column = 0; column <= COLUMNS; column += 1) {
      corners.push(cornerAt(column, row));
    }
  }

  const corner = (column: number, row: number): Corner =>
    corners[row * (COLUMNS + 1) + column] ?? { x: 0, y: 0, z: 0 };

  /**
   * The two triangles of a square. Which way it is cut alternates, but for
   * a square jostled so far out of true that the cut would fold one of its
   * triangles over to face down. Cut the other way, neither folds.
   */
  const squareAt = (column: number, row: number): Triangle[] => {
    const a = corner(column, row);
    const b = corner(column + 1, row);
    const c = corner(column + 1, row + 1);
    const d = corner(column, row + 1);

    const across: Triangle[] = [
      [a, d, b],
      [b, d, c],
    ];

    const along: Triangle[] = [
      [a, d, c],
      [a, c, b],
    ];

    const [usual, other] =
      (column + row) % 2 === 0 ? [across, along] : [along, across];

    return usual.every(facesUp) ? usual : other;
  };

  const triangles: Triangle[] = [];

  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      triangles.push(...squareAt(column, row));
    }
  }

  const meshHeightAt = (x: number, z: number): number => {
    const column = Math.floor((x - WEST) / CELL);
    const row = Math.floor((z - NORTH) / CELL);

    for (let r = row - 1; r <= row + 1; r += 1) {
      for (let c = column - 1; c <= column + 1; c += 1) {
        if (r >= 0 && c >= 0 && r < ROWS && c < COLUMNS) {
          const base = (r * COLUMNS + c) * 2;

          for (const triangle of [triangles[base], triangles[base + 1]]) {
            const height = triangle ? heightIn(triangle, x, z) : null;

            if (height !== null) {
              return height;
            }
          }
        }
      }
    }

    return -SEA_DEPTH;
  };

  const bed = toGround(BED_AT);
  const bedLies = meshHeightAt(bed.x, bed.z);

  // The shelter's floor is level with the highest of the ground under it,
  // so that it is a step up from the hill on one side and none on the other.
  let floor = Number.NEGATIVE_INFINITY;

  for (let across = -FLOOR_SAMPLES; across <= FLOOR_SAMPLES; across += 1) {
    for (let forward = -FLOOR_SAMPLES; forward <= FLOOR_SAMPLES; forward += 1) {
      const spot = toGround(
        fromBuilding(
          SHELTER,
          ((forward / FLOOR_SAMPLES) * SHELTER.depth) / 2,
          ((across / FLOOR_SAMPLES) * SHELTER.width) / 2
        )
      );

      floor = Math.max(floor, meshHeightAt(spot.x, spot.z));
    }
  }

  return {
    heightAt: meshHeightAt,
    standingAt: (x, z) => {
      const height = meshHeightAt(x, z);
      const point = toMap(x, z);

      if (isOnJetty(point)) {
        return Math.max(height, JETTY.deck);
      }

      const off = clearOf(SHELTER, point);

      if (off < FLOOR_STEP) {
        return Math.max(height, mix(floor, height, off / FLOOR_STEP));
      }

      const lift = bedLiftAt(Math.hypot(x - bed.x, z - bed.z));

      return lift > 0 ? Math.max(height, bedLies + lift) : height;
    },
    triangles,
  };
};

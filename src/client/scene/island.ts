import type { Point } from "../../world/map.ts";
import { MAP_HEIGHT, MAP_WIDTH } from "../../world/map.ts";
import { roundedLoop } from "./shapes.ts";

/**
 * The lie of the land: where the shore runs and where the island's features
 * sit, as points on the world's flat map. The world itself knows only the
 * places and the tracks; everything here is how the island looks.
 */

/** How many metres one unit of the map is. Bigfish ambles at 0.8 m a second. */
export const METRES_PER_UNIT = 0.2;

/** A spot on the ground, in metres: x runs east and z runs south. */
export interface Spot {
  x: number;
  z: number;
}

/** A point on the map as a spot on the ground. The map's middle is 0, 0. */
export const toGround = (point: Point): Spot => ({
  x: (point.x - MAP_WIDTH / 2) * METRES_PER_UNIT,
  z: (point.y - MAP_HEIGHT / 2) * METRES_PER_UNIT,
});

/** A spot on the ground as a point on the map. */
export const toMap = (x: number, z: number): Point => ({
  x: x / METRES_PER_UNIT + MAP_WIDTH / 2,
  y: z / METRES_PER_UNIT + MAP_HEIGHT / 2,
});

/** The corners the shoreline is rounded off inside, going clockwise. */
const SHORE_CORNERS: readonly Point[] = [
  { x: 140, y: 195 },
  { x: 275, y: 118 },
  { x: 415, y: 92 },
  { x: 525, y: 36 },
  { x: 655, y: 38 },
  { x: 770, y: 100 },
  { x: 850, y: 215 },
  { x: 884, y: 345 },
  { x: 904, y: 470 },
  { x: 896, y: 578 },
  { x: 806, y: 632 },
  { x: 640, y: 646 },
  { x: 482, y: 644 },
  { x: 396, y: 630 },
  { x: 352, y: 584 },
  { x: 300, y: 568 },
  { x: 248, y: 584 },
  { x: 204, y: 630 },
  { x: 136, y: 596 },
  { x: 94, y: 470 },
  { x: 88, y: 345 },
  { x: 102, y: 255 },
];

/** Where the land meets the sea. */
export const SHORE: readonly Point[] = roundedLoop(SHORE_CORNERS);

export interface Oval extends Point {
  radiusX: number;
  radiusY: number;
}

/** The hill the Lookout stands on. */
export const HILL: Oval = { radiusX: 150, radiusY: 96, x: 590, y: 132 };

/** The freshwater pool at the Soak. */
export const POOL: Oval = { radiusX: 33, radiusY: 18, x: 512, y: 424 };

/** The bed of leaves at the Leafy Patch. */
export const PATCH: Oval = { radiusX: 36, radiusY: 18, x: 372, y: 188 };

/** The clear ground in the Hollow that Bigfish's bed lies on. */
export const BED: Oval = { radiusX: 21, radiusY: 10, x: 198, y: 297 };

/**
 * The old orchard, in the middle of the island's west: the orange trees
 * stand in it, and the grass under them is kept thick.
 */
export const ORCHARD: Oval = { radiusX: 46, radiusY: 54, x: 382, y: 336 };

/** The sand of the Cove, which runs down into the water with no step. */
export const COVE: Oval = { radiusX: 84, radiusY: 44, x: 300, y: 540 };

/** Where the jetty leaves the shore, and the way it heads out to sea. */
const JETTY_FROM: Point = { x: 862, y: 578 };
const JETTY_ANGLE = Math.atan2(35, 34);

export const JETTY = {
  /** The angle it heads out at, on the map. */
  angle: JETTY_ANGLE,
  /** How high its planks are above the sea, in metres. */
  deck: 0.62,
  halfWidth: 8,
  length: 96,
  /** How far along its planks start, where the beach is as high as they are. */
  start: 6,
} as const;

/** A point given along and across the jetty, as a point on the map. */
export const onJetty = (along: number, across: number): Point => ({
  x:
    JETTY_FROM.x +
    along * Math.cos(JETTY_ANGLE) -
    across * Math.sin(JETTY_ANGLE),
  y:
    JETTY_FROM.y +
    along * Math.sin(JETTY_ANGLE) +
    across * Math.cos(JETTY_ANGLE),
});

/** A place on the jetty: how far out from the shore, and how far to one side. */
export interface JettySpot {
  along: number;
  across: number;
}

/** How far along and across the jetty a point on the map is. */
export const alongJetty = (point: Point): JettySpot => {
  const dx = point.x - JETTY_FROM.x;
  const dy = point.y - JETTY_FROM.y;

  return {
    across: -dx * Math.sin(JETTY_ANGLE) + dy * Math.cos(JETTY_ANGLE),
    along: dx * Math.cos(JETTY_ANGLE) + dy * Math.sin(JETTY_ANGLE),
  };
};

/** Whether a point on the map is over the jetty's planks. */
export const isOnJetty = (point: Point): boolean => {
  const { along, across } = alongJetty(point);

  return (
    along >= JETTY.start &&
    along <= JETTY.length &&
    Math.abs(across) <= JETTY.halfWidth
  );
};

/** How far out from an oval's middle a point is: 1 is on its edge. */
export const reachIn = (oval: Oval, point: Point): number =>
  Math.hypot(
    (point.x - oval.x) / oval.radiusX,
    (point.y - oval.y) / oval.radiusY
  );

import { LANDMARK_IDS, wayOut } from "../../world/landmarks.ts";
import type { Point } from "../../world/map.ts";
import { PLACES, PLACE_IDS } from "../../world/map.ts";
import { USUAL, USUAL_REACH, leadFrom, sideAt } from "./camera.ts";
import { METRES_PER_UNIT } from "./island.ts";
import { OUTLOOK, STANDS } from "./layout.ts";
import type { Stand } from "./layout.ts";

/**
 * What the camera must be able to see. Wherever Bigfish stops, the camera
 * stands off to one side and looks across at Bigfish and a little ahead;
 * nothing tall may stand in the middle of that picture. Whatever plants
 * the island or sets things out on it asks here first.
 */

/** Everywhere Bigfish stops: at each place, and at the spot for each thing. */
export const STOPS: readonly Stand[] = [
  ...PLACE_IDS.map((id) => ({ at: PLACES[id], facing: OUTLOOK[id] })),
  ...STANDS,
];

/** The way Bigfish faces at a stop, as an angle on the map. */
const headingAt = (stop: Stand): number =>
  Math.atan2(stop.facing.y - stop.at.y, stop.facing.x - stop.at.x);

/** What the camera looks at, left alone, at a stop: a little ahead of Bigfish. */
export const focusFor = (stop: Stand): Point => {
  const heading = headingAt(stop);
  const lead = leadFrom(USUAL) / METRES_PER_UNIT;

  return {
    x: stop.at.x + Math.cos(heading) * lead,
    y: stop.at.y + Math.sin(heading) * lead,
  };
};

/** Where the camera stands, left alone, to look at Bigfish at a stop. */
export const cameraFor = (stop: Stand): Point => {
  const side = sideAt(stop.at, headingAt(stop), false);
  const focus = focusFor(stop);
  const back = USUAL_REACH / METRES_PER_UNIT;

  return {
    x: focus.x + Math.cos(side) * back,
    y: focus.y + Math.sin(side) * back,
  };
};

/** How far a point is from the straight line between two others. */
export const offLine = (point: Point, from: Point, to: Point): number => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;

  const along = Math.max(
    0,
    Math.min(
      1,
      ((point.x - from.x) * (to.x - from.x) +
        (point.y - from.y) * (to.y - from.y)) /
        (length * length)
    )
  );

  return Math.hypot(
    point.x - (from.x + (to.x - from.x) * along),
    point.y - (from.y + (to.y - from.y) * along)
  );
};

/** The ways out to the landmarks, each as its straight pieces. */
const WAYS: readonly (readonly [Point, Point])[] = LANDMARK_IDS.flatMap(
  (id) => {
    const line = wayOut(id);

    return line.flatMap((from, index): [Point, Point][] => {
      const to = line[index + 1];

      return to ? [[from, to]] : [];
    });
  }
);

/**
 * How far a point is from the nearest way out to a landmark, in map units.
 * No track is worn there, but Bigfish walks it, so what grows keeps off it.
 */
export const offWays = (point: Point): number => {
  let least = Number.POSITIVE_INFINITY;

  for (const [from, to] of WAYS) {
    least = Math.min(least, offLine(point, from, to));
  }

  return least;
};

interface Sight {
  camera: Point;
  /** The way the camera looks, as a unit step on the map. */
  way: Point;
  /** How far in front of the camera the picture must be clear to. */
  depth: number;
}

/** How far past what it looks at the camera needs a clear view. */
const BEYOND = 8;

/** How far behind the camera counts as standing on it. */
const BEHIND = 4;

/**
 * How fast the middle of the picture widens with distance from the camera:
 * this much to either side for each unit away. It is the middle two thirds
 * of a wide picture; what stands nearer its edges frames it and is welcome.
 */
const SPREAD = 0.42;

const SIGHTS: readonly Sight[] = STOPS.map((stop) => {
  const camera = cameraFor(stop);
  const focus = focusFor(stop);
  const depth = Math.hypot(focus.x - camera.x, focus.y - camera.y) || 1;

  return {
    camera,
    depth: depth + BEYOND,
    way: { x: (focus.x - camera.x) / depth, y: (focus.y - camera.y) / depth },
  };
});

/**
 * How far clear a point is of the middle of every picture the camera takes
 * of Bigfish at a stop, in map units. Nothing or less means it would stand
 * between the camera and Bigfish; a tree wants a few units to spare for its
 * trunk and its crown.
 */
export const offSight = (point: Point): number => {
  let least = Number.POSITIVE_INFINITY;

  for (const { camera, way, depth } of SIGHTS) {
    const dx = point.x - camera.x;
    const dy = point.y - camera.y;
    const ahead = dx * way.x + dy * way.y;

    if (ahead > -BEHIND && ahead < depth) {
      const aside = Math.abs(dx * way.y - dy * way.x);
      least = Math.min(least, aside - SPREAD * Math.max(ahead, 0));
    }
  }

  return least;
};

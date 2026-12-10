import { describe, expect, it } from "bun:test";

import {
  createGround,
  inlandOf,
  nearestOnTracks,
} from "../../../src/client/scene/ground.ts";
import { ORCHARD, reachIn } from "../../../src/client/scene/island.ts";
import {
  LANDMARK_STANDS,
  SHED,
  CAFE,
} from "../../../src/client/scene/layout.ts";
import { lushAt } from "../../../src/client/scene/meadow.ts";
import {
  ORCHARD_THINGS,
  ORCHARD_TREES,
} from "../../../src/client/scene/orchard.ts";
import { TREES, WILD_TREES } from "../../../src/client/scene/planting.ts";
import { buildScenery } from "../../../src/client/scene/scenery.ts";
import {
  STOPS,
  cameraFor,
  focusFor,
  offLine,
  offSight,
  offWays,
} from "../../../src/client/scene/sight.ts";
import { TRACK_LINES } from "../../../src/world/map.ts";
import type { Point } from "../../../src/world/map.ts";
import { yearOf } from "../../../src/world/year.ts";

/** How close a tree's trunk may stand to a track, in map units. */
const CLEAR_OF_TRACK = 9;

/** A building keeps this far back from every track, in map units. */
const CLEAR_OF_WALLS = 4;

/** How close a trunk may come to the camera's line of sight, in map units. */
const CLEAR_OF_SIGHT = 5;

const isInside = (
  building: { at: Point; front: Point; width: number; depth: number },
  point: Point
): boolean => {
  const dx = point.x - building.at.x;
  const dy = point.y - building.at.y;
  const forward = dx * building.front.x + dy * building.front.y;
  const across = -dx * building.front.y + dy * building.front.x;

  return (
    Math.abs(forward) < building.depth / 2 &&
    Math.abs(across) < building.width / 2
  );
};

describe("what grows on the island", () => {
  it("stands every tree on dry land", () => {
    const wet = TREES.filter((tree) => inlandOf(tree) < 8);

    expect(wet).toStrictEqual([]);
  });

  it("keeps every tree off the tracks", () => {
    const inTheWay = TREES.filter(
      (tree) => nearestOnTracks(tree).distance < CLEAR_OF_TRACK
    );

    expect(inTheWay).toStrictEqual([]);
  });

  it("leaves the camera a clear sight of Bigfish wherever Bigfish stops", () => {
    // The orange trees are what Bigfish looks at from the edge of the orchard,
    // so they are in that picture. They are checked by themselves below.
    const blocked = TREES.filter(
      (tree) => tree.kind !== "orange" && offSight(tree) < CLEAR_OF_SIGHT
    );

    expect(blocked).toStrictEqual([]);
  });

  it("has no orange tree between the camera and Bigfish at the orchard", () => {
    const stand = LANDMARK_STANDS.orchard;
    const camera = cameraFor(stand);

    const between = ORCHARD_TREES.filter(
      (tree) => offLine(tree, camera, stand.at) < CLEAR_OF_SIGHT * 2
    );

    expect(between).toStrictEqual([]);
  });

  it("grows nothing as big as a tree on the ways out to the landmarks", () => {
    const onTheWay = TREES.filter((tree) => offWays(tree) < CLEAR_OF_TRACK);

    expect(onTheWay).toStrictEqual([]);
  });

  it("grows trees of every kind, and many of them", () => {
    const kinds = new Set(TREES.map((tree) => tree.kind));

    expect(TREES.length).toBeGreaterThan(90);
    expect([...kinds].toSorted()).toStrictEqual([
      "cypress",
      "olive",
      "orange",
      "pine",
      "tea-tree",
    ]);
  });
});

describe("where the camera looks", () => {
  it("looks a little ahead of Bigfish, from off to one side", () => {
    const [stop] = STOPS;
    const focus = stop && focusFor(stop);
    const camera = stop && cameraFor(stop);

    const lead =
      stop && focus && Math.hypot(focus.x - stop.at.x, focus.y - stop.at.y);

    const back =
      camera && focus && Math.hypot(camera.x - focus.x, camera.y - focus.y);

    expect(lead).toBeCloseTo(6.5, 1);
    expect(back).toBeGreaterThan(30);
  });

  it("counts what stands between it and Bigfish as in the way", () => {
    const [stop] = STOPS;
    const camera = stop && cameraFor(stop);
    const focus = stop && focusFor(stop);

    const between = camera &&
      focus && { x: (camera.x + focus.x) / 2, y: (camera.y + focus.y) / 2 };

    expect(between && offSight(between)).toBeLessThan(0);
    expect(offSight({ x: 20, y: 20 })).toBeGreaterThan(50);
  });
});

describe("what is built on the island", () => {
  it("leaves the camera outside, wherever Bigfish stops", () => {
    const indoors = STOPS.map((stop) => cameraFor(stop)).filter(
      (camera) => isInside(SHED, camera) || isInside(CAFE, camera)
    );

    expect(indoors).toStrictEqual([]);
  });

  it("keeps the tracks out of the buildings", () => {
    const inside = [SHED, CAFE].flatMap((building) =>
      TRACK_LINES.flatMap((track) =>
        track.points.filter((point) => {
          const dx = point.x - building.at.x;
          const dy = point.y - building.at.y;
          const forward = dx * building.front.x + dy * building.front.y;
          const across = -dx * building.front.y + dy * building.front.x;

          return (
            Math.abs(forward) < building.depth / 2 + CLEAR_OF_WALLS &&
            Math.abs(across) < building.width / 2 + CLEAR_OF_WALLS
          );
        })
      )
    );

    expect(inside).toStrictEqual([]);
  });

  // Building the whole island is the slowest thing the tests do: a second or
  // two alone, and more than the usual five when the machine is busy.
  it(
    "builds the scenery, with a lamp at each place that has one and the fire",
    { timeout: 30_000 },
    () => {
      const scenery = buildScenery(createGround(), yearOf(0));
      const corners = scenery.solid.getAttribute("position").count;

      expect(corners % 3).toBe(0);
      expect(corners).toBeGreaterThan(20_000);
      expect(scenery.glass.getAttribute("position").count).toBeGreaterThan(0);
      expect(scenery.lamps).toHaveLength(5);
    }
  );

  it("knows how far each corner of what grows may move in the wind", () => {
    const { growing, rooted } = buildScenery(createGround(), yearOf(6));
    const corners = growing.getAttribute("position").count;

    expect(growing.getAttribute("sway").count).toBe(corners);
    expect(rooted % 3).toBe(0);
    expect(rooted).toBeGreaterThan(0);
    expect(rooted).toBeLessThan(corners);
  });
});

describe("the orchard", () => {
  const oranges = TREES.filter((tree) => tree.kind === "orange");

  it("is a dozen orange trees, each with room about it", () => {
    const nearest = oranges.map((tree) =>
      Math.min(
        ...TREES.filter((other) => other !== tree).map((other) =>
          Math.hypot(other.x - tree.x, other.y - tree.y)
        )
      )
    );

    expect(oranges).toHaveLength(ORCHARD_TREES.length);
    expect(oranges).toHaveLength(12);
    expect(Math.min(...nearest)).toBeGreaterThan(15);
  });

  it("stands in thick grass, with no wild tree among its rows", () => {
    const thin = oranges.filter((tree) => lushAt(tree) < 0.9);
    const among = WILD_TREES.filter((tree) => reachIn(ORCHARD, tree) < 1.2);

    expect(thin).toStrictEqual([]);
    expect(among).toStrictEqual([]);
  });

  it("is out of the way of every track", () => {
    const near = [...oranges, ...ORCHARD_THINGS].filter(
      (thing) => nearestOnTracks(thing).distance < 40
    );

    expect(near).toStrictEqual([]);
  });
});

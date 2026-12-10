import { describe, expect, it } from "bun:test";

import { MeshLambertMaterial } from "three";

import { createClouds } from "../../../src/client/scene/clouds.ts";
import {
  createGround,
  inlandOf,
  nearestOnTracks,
} from "../../../src/client/scene/ground.ts";
import { toGround } from "../../../src/client/scene/island.ts";
import {
  LANDMARK_STANDS,
  PARASOL,
  SEATS,
  SHED,
  CAFE,
  TOWEL_AT,
  WANDERS,
  clearOf,
} from "../../../src/client/scene/layout.ts";
import type { Stand } from "../../../src/client/scene/layout.ts";
import { WILD_TREES } from "../../../src/client/scene/planting.ts";
import {
  cameraFor,
  offLine,
  offSight,
} from "../../../src/client/scene/sight.ts";
import { createSite } from "../../../src/client/scene/site.ts";
import {
  BENCHES,
  THINGS,
  clearOfThings,
  setOut,
} from "../../../src/client/scene/things.ts";
import type { Point } from "../../../src/world/map.ts";
import { yearOf } from "../../../src/world/year.ts";

/**
 * Where Bigfish goes to look at a thing: out at a landmark, and on a wander
 * that goes nowhere in particular. The thing is in the picture there, as it
 * is meant to be.
 */
const LOOKS: readonly Stand[] = [
  ...Object.values(LANDMARK_STANDS),
  ...Object.values(WANDERS),
];

/** How near a thing is to where Bigfish stands or looks, to be what is looked at. */
const LOOKED_AT_WITHIN = 22;

const apart = (one: Point, other: Point): number =>
  Math.hypot(one.x - other.x, one.y - other.y);

/** The looks a thing is near enough to be the subject of. */
const looksAt = (thing: Point): Stand[] =>
  LOOKS.filter(
    (look) =>
      Math.min(apart(thing, look.at), apart(thing, look.facing)) <
      LOOKED_AT_WITHIN
  );

/** Whether a thing stands between the camera and Bigfish at a look. */
const hides = (thing: Point, look: Stand): boolean => {
  const camera = cameraFor(look);

  return (
    offLine(thing, camera, look.at) < 3 &&
    apart(thing, camera) < apart(look.at, camera) - 3
  );
};

/** How far out from its middle the towel's corners are, in metres. */
const TOWEL_REACH = 1.02;

/**
 * How far over the sand each corner of the towel under the parasol is, in
 * metres. The towel is the only thing so near its own middle and so low.
 */
const towelOverSand = (): number[] => {
  const ground = createGround();
  const site = createSite(ground, yearOf(0));
  setOut(site);

  const middle = toGround(TOWEL_AT);
  const { positions } = site.solid;
  const over: number[] = [];

  for (let index = 0; index < positions.length; index += 3) {
    const [x = 0, y = 0, z = 0] = positions.slice(index, index + 3);
    const above = y - ground.heightAt(x, z);
    const near = Math.hypot(x - middle.x, z - middle.z) < TOWEL_REACH;

    if (near && Math.abs(above) < 0.5) {
      over.push(above);
    }
  }

  return over;
};

describe("the towel under the parasol at the Cove", () => {
  it("lies on the sand from end to end, neither floating over it nor sunk in it", () => {
    const over = towelOverSand();

    // Five stripes, each a box of twelve triangles.
    expect(over).toHaveLength(5 * 12 * 3);
    expect(Math.min(...over)).toBeGreaterThan(0.005);
    expect(Math.max(...over)).toBeLessThan(0.035);
  });
});

describe("the things set out on the island", () => {
  it("stand on dry land, off the tracks and outside the buildings", () => {
    const wet = THINGS.filter((thing) => inlandOf(thing) < 6);

    const inTheWay = THINGS.filter(
      (thing) => nearestOnTracks(thing).distance < 8
    );

    const indoors = THINGS.filter(
      (thing) => clearOf(SHED, thing) < 1 || clearOf(CAFE, thing) < 1
    );

    expect(wet).toStrictEqual([]);
    expect(inTheWay).toStrictEqual([]);
    expect(indoors).toStrictEqual([]);
  });

  it("leave the camera a clear sight of Bigfish wherever Bigfish stops", () => {
    // The parasol at the Cove is what Bigfish sits under there, so it is in
    // the picture, but it has to be on the far side of Bigfish.
    const blocking = THINGS.filter(
      (thing) =>
        thing !== PARASOL.at &&
        looksAt(thing).length === 0 &&
        offSight(thing) < 6
    );

    const camera = cameraFor(SEATS.cove);

    const toParasol = Math.hypot(
      PARASOL.at.x - camera.x,
      PARASOL.at.y - camera.y
    );

    const toBigfish = Math.hypot(
      SEATS.cove.at.x - camera.x,
      SEATS.cove.at.y - camera.y
    );

    expect(blocking).toStrictEqual([]);
    expect(toParasol).toBeGreaterThan(toBigfish);
  });

  it("are in the picture where Bigfish goes to look at them, and not in the way", () => {
    const hiding = THINGS.filter((thing) =>
      looksAt(thing).some((look) => hides(thing, look))
    );

    expect(hiding).toStrictEqual([]);
  });

  it("have no tree growing through them", () => {
    const [bench] = BENCHES;

    const nearest = Math.min(...WILD_TREES.map((tree) => clearOfThings(tree)));

    expect(bench && clearOfThings(bench.at)).toBe(0);
    expect(clearOfThings({ x: 20, y: 20 })).toBeGreaterThan(100);
    expect(nearest).toBeGreaterThan(8);
  });
});

describe("the clouds", () => {
  const view = {
    cameraHeight: 2,
    day: 1,
    towardsSun: [0.5, 0.7, 0.5],
    weather: "breezy",
  } as const;

  it("drift on the wind", () => {
    const clouds = createClouds();
    clouds.update(view, 0);
    const [first] = clouds.group.children;
    const before = first?.position.clone();
    clouds.update(view, 10);

    expect(before && first?.position.distanceTo(before)).toBeGreaterThan(20);
    expect(clouds.group.visible).toBeTruthy();
  });

  it("thin away when the camera is high over the island", () => {
    const clouds = createClouds();
    clouds.update({ ...view, cameraHeight: 120 }, 0);

    expect(clouds.group.visible).toBeFalsy();
  });

  it("mark each material they shade as its own kind", () => {
    const clouds = createClouds();
    const plain = new MeshLambertMaterial();
    const key = plain.customProgramCacheKey();
    const shaded = clouds.shade(plain);

    expect(shaded).toBe(plain);
    expect(shaded.customProgramCacheKey()).not.toBe(key);
  });
});

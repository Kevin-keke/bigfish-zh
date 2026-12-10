import { describe, expect, it } from "bun:test";

import {
  createGround,
  nearestOnTracks,
} from "../../../src/client/scene/ground.ts";
import {
  METRES_PER_UNIT,
  PATCH,
  reachIn,
  toGround,
} from "../../../src/client/scene/island.ts";
import { BOWL_AT, HEARTH_AT, SPOTS } from "../../../src/client/scene/layout.ts";
import { tendPatch } from "../../../src/client/scene/leafy-patch.ts";
import { lushAt } from "../../../src/client/scene/meadow.ts";
import { BERRY, BERRY_DARK } from "../../../src/client/scene/palette.ts";
import type { Rgb } from "../../../src/client/scene/palette.ts";
import { cameraFor } from "../../../src/client/scene/sight.ts";
import { createSite } from "../../../src/client/scene/site.ts";
import type { Point } from "../../../src/world/map.ts";
import { yearOf } from "../../../src/world/year.ts";

const apart = (one: Point, other: Point): number =>
  Math.hypot(one.x - other.x, one.y - other.y);

/** Whether a colour is another made a little lighter or darker, or itself. */
const isShadeOf = (colour: readonly number[], of: Rgb): boolean => {
  const [red = 0, green = 0, blue = 0] = colour;
  const by = red / of[0];

  return (
    Math.abs(by - 1) < 0.1 &&
    Math.abs(green - of[1] * by) < 1e-9 &&
    Math.abs(blue - of[2] * by) < 1e-9
  );
};

/** How far the rim of the bowl is from its middle, in metres. */
const RIM = 0.245;

/** One corner of a berry, as where it is from the middle of the bowl. */
interface BerryCorner {
  /** How far from the bowl's middle it is, in metres. */
  out: number;
  /** How much of that is away from where Bigfish eats. */
  beyond: number;
}

/** Every corner of every berry in the bowl and on the ground about it. */
const berriesAboutTheBowl = (): BerryCorner[] => {
  const site = createSite(createGround(), yearOf(0));
  tendPatch(site);

  const { colours, positions } = site.solid;
  const bowl = toGround(BOWL_AT);
  const pikku = toGround(SPOTS.eat?.at ?? BOWL_AT);
  const reach = Math.hypot(bowl.x - pikku.x, bowl.z - pikku.z);
  const berries: BerryCorner[] = [];

  for (let index = 0; index < positions.length; index += 3) {
    const colour = colours.slice(index, index + 3);
    const east = (positions[index] ?? 0) - bowl.x;
    const south = (positions[index + 2] ?? 0) - bowl.z;
    const out = Math.hypot(east, south);

    if (
      out < 1 &&
      (isShadeOf(colour, BERRY) || isShadeOf(colour, BERRY_DARK))
    ) {
      berries.push({
        beyond:
          (east * (bowl.x - pikku.x) + south * (bowl.z - pikku.z)) / reach,
        out,
      });
    }
  }

  return berries;
};

describe("the fire at the Leafy Patch", () => {
  it("burns among the leaves, off the tracks, with nothing growing in it", () => {
    expect(reachIn(PATCH, HEARTH_AT)).toBeLessThan(1);
    expect(nearestOnTracks(HEARTH_AT).distance).toBeGreaterThan(8);
    expect(lushAt(HEARTH_AT)).toBeLessThan(0.05);
  });

  it("is ahead of Bigfish at the spot Bigfish eats from, a few steps off", () => {
    const stop = SPOTS.eat;
    const ahead = stop && apart(stop.at, stop.facing);
    const beyond = stop && apart(HEARTH_AT, stop.facing);
    const away = stop && apart(stop.at, HEARTH_AT);

    expect(away).toBeGreaterThan(10);
    expect(away).toBeLessThan(20);
    expect(beyond).toBeLessThan(ahead ?? 0);
  });

  it("is behind Bigfish from where the camera stands, and not in front", () => {
    const stop = SPOTS.eat;
    const camera = stop && cameraFor(stop);
    const toBigfish = stop && camera && apart(camera, stop.at);
    const toFire = camera && apart(camera, HEARTH_AT);

    expect(toFire).toBeGreaterThan(toBigfish ?? Number.POSITIVE_INFINITY);
  });
});

describe("Bigfish's bowl at the Leafy Patch", () => {
  it("is where Bigfish's nose comes down at the spot Bigfish eats from", () => {
    const stop = SPOTS.eat;
    const reach = stop && apart(stop.at, BOWL_AT);

    const nearer =
      stop && apart(stop.at, stop.facing) - apart(BOWL_AT, stop.facing);

    expect((reach ?? 0) * METRES_PER_UNIT).toBeGreaterThan(0.6);
    expect((reach ?? 0) * METRES_PER_UNIT).toBeLessThan(0.9);
    // Straight ahead: every step to it is a step towards what Bigfish faces.
    expect(nearer).toBeCloseTo(reach ?? 0, 6);
  });

  it("is beyond Bigfish on the way in from the track, and clear of the fire", () => {
    const stop = SPOTS.eat;
    const walked = stop && nearestOnTracks(stop.at).distance;

    expect(nearestOnTracks(BOWL_AT).distance).toBeGreaterThan(walked ?? 0);
    expect(apart(BOWL_AT, HEARTH_AT) * METRES_PER_UNIT).toBeGreaterThan(1.5);
    expect(reachIn(PATCH, BOWL_AT)).toBeLessThan(1);
  });

  it("is heaped with berries, and two have rolled off it on the side away from Bigfish", () => {
    const berries = berriesAboutTheBowl();
    const heaped = berries.filter(({ out }) => out <= RIM);
    const rolledOff = berries.filter(({ out }) => out > RIM);

    // A berry has twenty facets, of three corners each.
    expect(heaped).toHaveLength(19 * 60);
    expect(rolledOff).toHaveLength(2 * 60);
    expect(Math.min(...rolledOff.map(({ beyond }) => beyond))).toBeGreaterThan(
      0.15
    );
    expect(Math.max(...rolledOff.map(({ out }) => out))).toBeLessThan(0.45);
  });
});

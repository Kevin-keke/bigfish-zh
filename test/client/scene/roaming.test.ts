import { describe, expect, it } from "bun:test";

import { settledAt } from "../../../src/client/scene/animals.ts";
import {
  TRACK_HALF_WIDTH,
  heightAt,
  nearestOnTracks,
} from "../../../src/client/scene/ground.ts";
import {
  HAUNTS,
  SHED,
  CAFE,
  clearOf,
  outsideHaunts,
} from "../../../src/client/scene/layout.ts";
import { TREES } from "../../../src/client/scene/planting.ts";
import { ANIMALS, roam } from "../../../src/client/scene/roaming.ts";
import type { AnimalKind } from "../../../src/world/animals.ts";
import { ANIMAL_PLACES, animalsAt } from "../../../src/world/animals.ts";
import type { Point } from "../../../src/world/map.ts";
import { PLACES } from "../../../src/world/map.ts";

const awake = (): number => 0;

/** The night, for everything but the frogs. */
const night = (kind: AnimalKind): number => (kind === "frogs" ? 0 : 1);

const between = (one: Point, other: Point): number =>
  Math.hypot(one.x - other.x, one.y - other.y);

/** The places whose animals live on the land, and the ones in the sea. */
const ASHORE = ANIMAL_PLACES.filter((place) => animalsAt(place) !== "fish");
const AFLOAT = ANIMAL_PLACES.filter((place) => animalsAt(place) === "fish");

/** How far Bigfish will walk from a place to sit with its animals. */
const A_SHORT_WALK = 45;

/** The fish are further: Bigfish goes down to the water's edge for them. */
const DOWN_TO_THE_WATER = 55;

/** Points round the edge of a haunt, and its middle. */
const groundOf = (place: (typeof ANIMAL_PLACES)[number]): Point[] => {
  const haunt = HAUNTS[place];

  if (!haunt) {
    return [];
  }

  return [
    haunt.at,
    ...Array.from({ length: 12 }, (_, turn) => ({
      x: haunt.at.x + Math.cos((turn / 12) * Math.PI * 2) * haunt.reach,
      y: haunt.at.y + Math.sin((turn / 12) * Math.PI * 2) * haunt.reach,
    })),
  ];
};

/** The furthest any animal gets in one frame, over a stretch of time. */
const furthestInAFrame = (seconds: number): number => {
  const frame = 1 / 60;
  let most = 0;
  let before = roam(0, awake);

  for (let at = frame; at < seconds; at += frame) {
    const now = roam(at, awake);

    for (const [index, where] of now.entries()) {
      most = Math.max(most, between(where.at, before[index]?.at ?? where.at));
    }

    before = now;
  }

  return most;
};

describe("where the animals live", () => {
  it("is beside every place the world says they live, and no other", () => {
    expect(Object.keys(HAUNTS).toSorted()).toStrictEqual(
      ANIMAL_PLACES.toSorted()
    );
    // The fish are not among them: they swim in schools of their own.
    expect(new Set(ANIMALS.map((animal) => animal.place))).toStrictEqual(
      new Set(ASHORE)
    );
    expect(
      ANIMALS.every((animal) => animal.kind === animalsAt(animal.place))
    ).toBeTruthy();
  });

  it("is dry ground, and level enough to sit on", () => {
    const spreads = ASHORE.map((place) => {
      const heights = groundOf(place).map((point) => heightAt(point));

      return {
        lowest: Math.min(...heights),
        spread: Math.max(...heights) - Math.min(...heights),
      };
    });

    expect(Math.min(...spreads.map((found) => found.lowest))).toBeGreaterThan(
      0
    );
    expect(Math.max(...spreads.map((found) => found.spread))).toBeLessThan(1);
  });

  it("is under the sea all over for the fish, with dry sand to watch from", () => {
    const shallowest = Math.max(
      ...AFLOAT.flatMap((place) => groundOf(place)).map((point) =>
        heightAt(point)
      )
    );

    const watched = AFLOAT.map((place) => HAUNTS[place]?.from ?? PLACES[place]);

    expect(AFLOAT).toStrictEqual(["cove"]);
    expect(shallowest).toBeLessThan(-0.25);
    expect(
      Math.min(...watched.map((point) => heightAt(point)))
    ).toBeGreaterThan(0);
  });

  it("is off the tracks and clear of walls", () => {
    const crowded = ANIMAL_PLACES.filter((place) => {
      const reach = HAUNTS[place]?.reach ?? 0;
      const middle = HAUNTS[place]?.at ?? PLACES[place];

      return (
        nearestOnTracks(middle).distance <= reach + TRACK_HALF_WIDTH ||
        Math.min(clearOf(SHED, middle), clearOf(CAFE, middle)) <= reach
      );
    });

    expect(crowded).toStrictEqual([]);
  });

  it("has no tree growing in it", () => {
    const nearest = Math.min(...TREES.map((tree) => outsideHaunts(tree)));

    expect(nearest).toBeGreaterThan(4);
  });

  it("is a short walk from the place, with Bigfish sat just outside it", () => {
    const awkward = ANIMAL_PLACES.filter((place) => {
      const haunt = HAUNTS[place];

      const walk = AFLOAT.includes(place) ? DOWN_TO_THE_WATER : A_SHORT_WALK;

      return (
        !haunt ||
        between(haunt.from, PLACES[place]) >= walk ||
        between(haunt.from, haunt.at) <= haunt.reach + 3
      );
    });

    expect(awkward).toStrictEqual([]);
  });
});

describe("how the animals get about", () => {
  it("keeps every one of them inside its haunt", () => {
    let furthest = Number.NEGATIVE_INFINITY;

    for (let seconds = 0; seconds < 900; seconds += 0.37) {
      for (const where of roam(seconds, awake)) {
        furthest = Math.max(furthest, outsideHaunts(where.at));
      }
    }

    // Making room for another can push one a little way over the edge.
    expect(furthest).toBeLessThan(1.5);
  });

  it("never has one jump from one spot to another between frames", () => {
    // A third of a map unit in a frame is four metres in a second.
    expect(furthestInAFrame(90)).toBeLessThan(0.34);
  });

  it("has them all move, and all sit still in between", () => {
    const sitting = new Set<number>();
    const moving = new Set<number>();

    for (let seconds = 0; seconds < 60; seconds += 0.1) {
      for (const [index, where] of roam(seconds, awake).entries()) {
        (where.sat > 0 ? sitting : moving).add(index);
      }
    }

    expect(sitting.size).toBe(ANIMALS.length);
    expect(moving.size).toBe(ANIMALS.length);
  });

  it("keeps two that have sat down from sitting on top of each other", () => {
    let nearest = Number.POSITIVE_INFINITY;

    for (let seconds = 0; seconds < 600; seconds += 0.53) {
      const found = roam(seconds, awake);

      for (const [index, where] of found.entries()) {
        for (let next = index + 1; next < found.length; next += 1) {
          const other = found[next];

          if (
            other &&
            ANIMALS[next]?.place === ANIMALS[index]?.place &&
            Math.min(where.sat, where.left, other.sat, other.left) > 1
          ) {
            nearest = Math.min(nearest, between(where.at, other.at));
          }
        }
      }
    }

    // A map unit is a fifth of a metre: the smallest of them is wider.
    expect(nearest).toBeGreaterThan(1);
  });

  it("puts the rabbits and the birds to bed, and leaves the frogs up", () => {
    const early = roam(10, night);
    const late = roam(400, night);

    const stirred = ANIMALS.filter(
      (_, index) =>
        between(
          early[index]?.at ?? PLACES.soak,
          late[index]?.at ?? PLACES.soak
        ) > 0.01
    );

    expect(stirred.length).toBeGreaterThan(0);
    expect(new Set(stirred.map((animal) => animal.kind))).toStrictEqual(
      new Set(["frogs"])
    );
    expect(
      late.every(
        (where, index) => ANIMALS[index]?.kind === "frogs" || where.lift === 0
      )
    ).toBeTruthy();
  });

  it("settles them at dusk and has them up again at dawn", () => {
    expect([12, 19.9, 6.1].map(settledAt)).toStrictEqual([0, 0, 0]);
    expect([23, 3].map(settledAt)).toStrictEqual([1, 1]);
    expect(settledAt(20.4)).toBeGreaterThan(0);
    expect(settledAt(20.4)).toBeLessThan(1);
  });
});

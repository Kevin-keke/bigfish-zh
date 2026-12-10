import { describe, expect, it } from "bun:test";

import { DAY_MS, MINUTE, dayStartAt } from "../../src/world/clock.ts";
import {
  LANDMARKS,
  LANDMARK_IDS,
  dryFor,
  isTidal,
  isUncovered,
  landmarksNear,
  nameOf,
  walkDuration,
  walkLine,
  wayOut,
} from "../../src/world/landmarks.ts";
import {
  PLACES,
  PLACE_IDS,
  TRACK_LINES,
  findRoute,
  routeDuration,
} from "../../src/world/map.ts";
import type { Point } from "../../src/world/map.ts";
import { TIDE_PERIOD_MS, tideAt } from "../../src/world/tide.ts";

const SECONDS = 1000;
const SEED = 11;

/** Every ten minutes of a fortnight, which has tides of every size in it. */
const FORTNIGHT = Array.from(
  { length: 14 * 24 * 6 },
  (_, step) => dayStartAt(100 * DAY_MS) + step * 10 * MINUTE
);

/** How far a point is from a piece of line between two others. */
const offPiece = (point: Point, from: Point, to: Point): number => {
  const along = Math.max(
    0,
    Math.min(
      1,
      ((point.x - from.x) * (to.x - from.x) +
        (point.y - from.y) * (to.y - from.y)) /
        ((to.x - from.x) ** 2 + (to.y - from.y) ** 2 || 1)
    )
  );

  return Math.hypot(
    point.x - (from.x + (to.x - from.x) * along),
    point.y - (from.y + (to.y - from.y) * along)
  );
};

/** How far a point is from the nearest track. */
const offTracks = (point: Point): number =>
  Math.min(
    ...TRACK_LINES.flatMap(({ points }) =>
      points.flatMap((from, index) => {
        const to = points[index + 1];

        return to ? [offPiece(point, from, to)] : [];
      })
    )
  );

describe("the landmarks", () => {
  it("stand off the tracks, each a short walk from one place", () => {
    for (const id of LANDMARK_IDS) {
      const seconds = walkDuration({
        landmark: id,
        route: [LANDMARKS[id].near],
      });

      expect(offTracks(LANDMARKS[id])).toBeGreaterThan(8);
      expect(seconds).toBeGreaterThan(8 * SECONDS);
      expect(seconds).toBeLessThan(60 * SECONDS);
    }
  });

  it("are one to a place, with a second at the Cove and none at the Shed or the Cafe", () => {
    const near = PLACE_IDS.flatMap((place) => landmarksNear(place));

    expect(near.toSorted()).toStrictEqual(LANDMARK_IDS.toSorted());
    expect(landmarksNear("patch")).toStrictEqual(["orchard"]);
    expect(landmarksNear("shed")).toStrictEqual([]);
    expect(landmarksNear("cafe")).toStrictEqual([]);
    // The one the sea covers comes first: it cannot always be gone to.
    expect(landmarksNear("cove")).toStrictEqual(["pools", "boat"]);
  });

  it("are named, and say what they are in a sentence", () => {
    for (const id of LANDMARK_IDS) {
      expect(LANDMARKS[id].id).toBe(id);
      expect(LANDMARKS[id].name.length).toBeGreaterThan(0);
      expect(LANDMARKS[id].blurb.length).toBeGreaterThan(0);
    }
  });
});

describe("the rock pools", () => {
  it("are the only landmark the sea is ever over", () => {
    expect(LANDMARK_IDS.filter((id) => isTidal(id))).toStrictEqual(["pools"]);
    expect(FORTNIGHT.every((at) => isUncovered("boat", at, SEED))).toBeTruthy();
  });

  it("are out of the sea only while the tide is well out", () => {
    const below = LANDMARKS.pools.uncoveredBelow ?? 0;
    const dry = FORTNIGHT.filter((at) => isUncovered("pools", at, SEED));

    expect(below).toBeLessThan(-0.5);
    expect(dry.length).toBeGreaterThan(0);
    expect(dry.length).toBeLessThan(FORTNIGHT.length / 3);
    expect(dry.every((at) => tideAt(at, SEED).level < below)).toBeTruthy();
    expect(
      FORTNIGHT.every(
        (at) =>
          isUncovered("pools", at, SEED) || tideAt(at, SEED).level >= below
      )
    ).toBeTruthy();
  });

  it("say how long they will stay out of it, and nothing while under it", () => {
    const dry = FORTNIGHT.filter((at) => isUncovered("pools", at, SEED));
    const wet = FORTNIGHT.filter((at) => !isUncovered("pools", at, SEED));
    const longest = Math.max(...dry.map((at) => dryFor("pools", at, SEED)));

    expect(wet.every((at) => dryFor("pools", at, SEED) === 0)).toBeTruthy();
    expect(dry.every((at) => dryFor("pools", at, SEED) > 0)).toBeTruthy();
    // Never for as long as half a tide, and for some hours at the biggest.
    expect(longest).toBeLessThan(TIDE_PERIOD_MS / 2);
    expect(longest).toBeGreaterThan(180 * MINUTE);
  });

  it("are back under the sea when the time they said is up", () => {
    const at = FORTNIGHT.find((moment) => isUncovered("pools", moment, SEED));

    if (at === undefined) {
      throw new Error("The pools are never out of the sea.");
    }

    const left = dryFor("pools", at, SEED);

    expect(isUncovered("pools", at + left - 2 * MINUTE, SEED)).toBeTruthy();
    expect(isUncovered("pools", at + left + MINUTE, SEED)).toBeFalsy();
  });
});

describe("walking to and from a landmark", () => {
  it("goes out from the place and comes back the same way", () => {
    const out = walkLine({ landmark: "cairn", route: ["lookout"] });
    const back = walkLine({ leaving: "cairn", route: ["lookout"] });

    expect(out).toStrictEqual(wayOut("cairn"));
    expect(out.at(0)).toStrictEqual(PLACES.lookout);
    expect(out.at(-1)).toStrictEqual(LANDMARKS.cairn);
    expect(back).toStrictEqual(out.toReversed());
  });

  it("goes back by way of the place to get anywhere else", () => {
    const route = findRoute("patch", "hollow");
    const line = walkLine({ leaving: "orchard", route });
    const spur = walkDuration({ landmark: "orchard", route: ["patch"] });

    expect(line.at(0)).toStrictEqual(LANDMARKS.orchard);
    expect(line).toContainEqual(PLACES.patch);
    expect(line.at(-1)).toStrictEqual(PLACES.hollow);
    expect(walkDuration({ leaving: "orchard", route })).toBeCloseTo(
      routeDuration(route) + spur,
      -1
    );
  });

  it("takes as long as a walk between places when no landmark is in it", () => {
    const route = findRoute("jetty", "lookout");

    expect(walkDuration({ route })).toBe(routeDuration(route));
    expect(walkLine({})).toStrictEqual([]);
  });
});

describe("naming where Bigfish was", () => {
  it("names a place or a landmark by its id, and leaves anything else", () => {
    expect(nameOf("patch")).toBe(PLACES.patch.name);
    expect(nameOf("orchard")).toBe("老果园");
    expect(nameOf("nowhere")).toBe("nowhere");
  });
});

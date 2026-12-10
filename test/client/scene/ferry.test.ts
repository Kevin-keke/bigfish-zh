import { describe, expect, it } from "bun:test";

import {
  FERRY_LENGTH,
  buildFerry,
  ferryAt,
  ferryDistance,
  ferryOn,
  ferryThrough,
} from "../../../src/client/scene/ferry.ts";
import type { Ferry } from "../../../src/client/scene/ferry.ts";
import {
  JETTY,
  METRES_PER_UNIT,
  alongJetty,
  isOnJetty,
} from "../../../src/client/scene/island.ts";
import { createForm } from "../../../src/client/scene/kit.ts";
import type { Form } from "../../../src/client/scene/kit.ts";
import {
  FERRY_BERTH,
  FERRY_OFFING,
  SPOTS,
} from "../../../src/client/scene/layout.ts";
import {
  INDOORS,
  TERRACOTTA,
  TERRACOTTA_DARK,
} from "../../../src/client/scene/palette.ts";
import type { Rgb } from "../../../src/client/scene/palette.ts";
import { offIslets } from "../../../src/client/scene/shoreline.ts";
import type { Activity } from "../../../src/world/activities.ts";
import type { Point } from "../../../src/world/map.ts";

/** How far the middle of the ferry stays from any rock, in map units. */
const CLEAR_OF_ROCK = 30;

const visit: Activity = {
  endsAt: 100_000,
  kind: "greet",
  placeId: "jetty",
  startedAt: 0,
};

/** How finely a visit is cut up to follow the ferry through it. */
const STEPS = 2000;

/** The ferry at every step of a visit, first to last. */
const THROUGHOUT: readonly Ferry[] = Array.from(
  { length: STEPS + 1 },
  (_, step) => ferryThrough(step / STEPS)
);

/** The steps of a visit, each with the one before it. */
const MOVES = THROUGHOUT.slice(1).map((after, index) => ({
  after,
  before: THROUGHOUT[index] ?? after,
  progress: (index + 1) / STEPS,
}));

/** How much of the way it is pointing it is also going: 1 is dead ahead. */
const headway = (before: Ferry, after: Ferry): number => {
  const moved = Math.hypot(after.x - before.x, after.y - before.y) || 1;

  return (
    (Math.cos(after.heading) * (after.x - before.x) +
      Math.sin(after.heading) * (after.y - before.y)) /
    moved
  );
};

/** Half the ferry's length, in map units. */
const HALF_LENGTH = FERRY_LENGTH / 2 / METRES_PER_UNIT;

/** How far a point is from the nearest of the jetty, in map units. */
const offJetty = (point: Point): number => {
  const { across, along } = alongJetty(point);

  return Math.hypot(
    Math.max(0, along - JETTY.length),
    Math.max(0, Math.abs(across) - JETTY.halfWidth)
  );
};

/** How near the jetty the ferry comes: its bow, its middle or its stern. */
const clearOfJetty = (ferry: Ferry): number =>
  Math.min(
    ...[-1, 0, 1].map((end) =>
      offJetty({
        x: ferry.x + Math.cos(ferry.heading) * HALF_LENGTH * end,
        y: ferry.y + Math.sin(ferry.heading) * HALF_LENGTH * end,
      })
    )
  );

/** Whether the ferry is neither bow to the shore nor bow to the sea. */
const isSwinging = ({ after }: (typeof MOVES)[number]): boolean =>
  Math.abs(Math.cos(after.heading - JETTY.angle)) < 0.98;

describe("the ferry", () => {
  it("comes in, ties up for most of the visit, and goes out again", () => {
    expect(ferryDistance(0)).toBe(1);
    expect(ferryDistance(0.15)).toBeGreaterThan(0);
    expect(ferryDistance(0.3)).toBe(0);
    expect(ferryDistance(0.75)).toBe(0);
    expect(ferryDistance(1)).toBeCloseTo(1);
  });

  it("is only there while Bigfish is meeting it", () => {
    const idle: Activity = { ...visit, kind: "idle" };

    expect(ferryAt(idle, 50_000)).toBeNull();
    expect(ferryAt({ ...visit, endsAt: null }, 50_000)).toBeNull();
    expect(ferryAt(visit, 50_000)).toMatchObject(FERRY_BERTH);
    expect(ferryAt(visit, 0)).toMatchObject(FERRY_OFFING);
  });

  it("ties up beside the jetty, not on it, where Bigfish stands to meet it", () => {
    const greet = SPOTS.greet?.at ?? FERRY_BERTH;

    expect(isOnJetty(FERRY_BERTH)).toBeFalsy();
    expect(isOnJetty(greet)).toBeTruthy();
    expect(
      Math.hypot(FERRY_BERTH.x - greet.x, FERRY_BERTH.y - greet.y)
    ).toBeLessThan(30);
  });

  it("keeps well off every islet, all the way in and out", () => {
    const closest = Math.min(
      ...Array.from({ length: 401 }, (_, step) =>
        offIslets(ferryOn(step / 400))
      )
    );

    // Its own width and half as much again, on the side nearest the rock.
    expect(closest).toBeGreaterThan(CLEAR_OF_ROCK);
  });

  it("comes in bow first and lies along the jetty once it is tied up", () => {
    const tiedUp = ferryOn(0);
    const farOut = ferryOn(1);

    expect(Math.cos(tiedUp.heading - (JETTY.angle + Math.PI))).toBeCloseTo(1);
    // Far out, its bow is still more towards the berth than away from it.
    expect(
      Math.cos(farOut.heading) * (FERRY_BERTH.x - farOut.x) +
        Math.sin(farOut.heading) * (FERRY_BERTH.y - farOut.y)
    ).toBeGreaterThan(0);
  });

  it("leaves bow first, and does not go out backwards", () => {
    const gone = MOVES.filter(({ progress }) => progress > 0.9);
    const last = THROUGHOUT.at(-1) ?? ferryOn(1);

    expect(
      gone.every(({ after, before }) => headway(before, after) > 0.99)
    ).toBeTruthy();
    // Out at sea, its bow is away from the berth it left.
    expect(
      Math.cos(last.heading) * (last.x - FERRY_BERTH.x) +
        Math.sin(last.heading) * (last.y - FERRY_BERTH.y)
    ).toBeGreaterThan(0);
  });

  it("backs off its berth before it swings round, well clear of the jetty", () => {
    const leaving = MOVES.filter(({ progress }) => progress > 0.5);
    const swinging = leaving.filter((move) => isSwinging(move));
    const [first] = swinging;

    // It is going astern when the swing begins, and it has left the berth.
    expect(swinging.length).toBeGreaterThan(0);
    expect(
      headway(first?.before ?? ferryOn(0), first?.after ?? ferryOn(0))
    ).toBeLessThan(0);
    // Three metres of water between the jetty and either end of it.
    expect(
      Math.min(...swinging.map(({ after }) => clearOfJetty(after)))
    ).toBeGreaterThan(3 / METRES_PER_UNIT);
  });

  it("goes steadily out once it has left, and never back towards the berth", () => {
    const outs = Array.from({ length: 241 }, (_, step) =>
      ferryDistance(0.76 + (step / 240) * 0.24)
    );

    expect(
      outs.every((out, index) => out >= (outs[index - 1] ?? 0))
    ).toBeTruthy();
  });

  it("neither jumps nor spins anywhere in a visit", () => {
    // A visit is ten minutes, so each step is under a third of a second.
    const SECONDS = 600 / STEPS;

    const fastest = Math.max(
      ...MOVES.map(
        ({ after, before }) =>
          (Math.hypot(after.x - before.x, after.y - before.y) *
            METRES_PER_UNIT) /
          SECONDS
      )
    );

    const quickest = Math.max(
      ...MOVES.map(
        ({ after, before }) =>
          Math.abs(after.heading - before.heading) / SECONDS
      )
    );

    // No faster than eight metres a second, nor than eight degrees a second.
    expect(fastest).toBeLessThan(8);
    expect(quickest).toBeLessThan((8 * Math.PI) / 180);
  });

  it("turns no more sharply than a boat its size could", () => {
    let sharpest = 0;

    for (let step = 1; step <= 400; step += 1) {
      const before = ferryOn((step - 1) / 400);
      const after = ferryOn(step / 400);
      const moved = Math.hypot(after.x - before.x, after.y - before.y);

      const turned = Math.abs(
        Math.atan2(
          Math.sin(after.heading - before.heading),
          Math.cos(after.heading - before.heading)
        )
      );

      sharpest = Math.max(sharpest, turned / moved);
    }

    // No tighter than a circle twenty-four metres across, three of its lengths.
    expect(sharpest).toBeLessThan(1 / 60);
  });
});

/** The ferry as it is built: all of it that is not glass, and its glass. */
const built = () => {
  const hull = createForm();
  const glass = createForm();
  buildFerry(hull, glass);

  return { glass, hull };
};

/** A corner of a facet: how far towards the bow, up, and to starboard. */
interface Corner {
  x: number;
  y: number;
  z: number;
}

/** One facet of a form: its three corners, and its colour. */
interface Facet {
  corners: readonly [Corner, Corner, Corner];
  colour: Rgb;
}

const CORNER = 3;
const FACET = CORNER * 3;

const cornerAt = (positions: readonly number[], index: number): Corner => ({
  x: positions[index] ?? 0,
  y: positions[index + 1] ?? 0,
  z: positions[index + 2] ?? 0,
});

const facetsOf = ({ colours, positions }: Form): Facet[] => {
  const facets: Facet[] = [];

  for (let index = 0; index < positions.length; index += FACET) {
    const [red = 0, green = 0, blue = 0] = colours.slice(index, index + CORNER);

    facets.push({
      colour: [red, green, blue],
      corners: [
        cornerAt(positions, index),
        cornerAt(positions, index + CORNER),
        cornerAt(positions, index + CORNER * 2),
      ],
    });
  }

  return facets;
};

const cornersOf = (form: Form): Corner[] =>
  facetsOf(form).flatMap((facet) => facet.corners);

/** The least and the most of a row of numbers. */
const spanOf = (values: readonly number[]): readonly [number, number] => [
  Math.min(...values),
  Math.max(...values),
];

/** Which way a facet standing along the ferry faces: to port, or starboard. */
const facingOf = ({ corners: [a, b, c] }: Facet): number =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

/** Whether a facet is painted one colour of the island's exactly. */
const isPainted = ({ colour }: Facet, paint: Rgb): boolean =>
  colour.join(",") === paint.join(",");

describe("the ferry as it is built", () => {
  it("is built about its own middle, a little longer at the rail than it is said to be", () => {
    const corners = cornersOf(built().hull);
    const [stern, bow] = spanOf(corners.map(({ x }) => x));
    const [port, starboard] = spanOf(corners.map(({ z }) => z));

    expect(bow).toBeCloseTo(-stern);
    expect(starboard).toBeCloseTo(-port);
    expect(bow - stern).toBeGreaterThan(FERRY_LENGTH);
    expect(bow - stern).toBeLessThan(FERRY_LENGTH * 1.05);
    // About a third as wide as it is long.
    expect((starboard - port) / (bow - stern)).toBeCloseTo(1 / 3, 1);
  });

  it("has a blunt bow towards x, and a square stern", () => {
    const corners = cornersOf(built().hull);
    const [stern, bow] = spanOf(corners.map(({ x }) => x));
    const [port, starboard] = spanOf(corners.map(({ z }) => z));

    const atBow = corners.filter(({ x }) => x > bow - 0.01);
    const atStern = corners.filter(({ x }) => x < stern + 0.01);
    const [, bowHalf] = spanOf(atBow.map(({ z }) => Math.abs(z)));
    const [, sternHalf] = spanOf(atStern.map(({ z }) => Math.abs(z)));

    expect(bowHalf).toBe(0);
    expect(sternHalf * 2).toBeGreaterThan((starboard - port) * 0.85);
    expect(sternHalf * 2).toBeLessThan(starboard - port);
  });

  it("sits in the water to its waterline, with its hull the dark of terracotta", () => {
    const { hull } = built();
    const [keel] = spanOf(cornersOf(hull).map(({ y }) => y));

    const under = facetsOf(hull).filter(({ corners }) =>
      corners.some(({ y }) => y < 0)
    );

    expect(keel).toBeLessThan(-0.3);
    expect(keel).toBeGreaterThan(-0.5);
    expect(under.length).toBeGreaterThan(0);
    expect(
      under.filter((facet) => !isPainted(facet, TERRACOTTA_DARK))
    ).toStrictEqual([]);
  });

  it("carries a mast on its cabin roof, aft, and nothing else so high", () => {
    const corners = cornersOf(built().hull);
    const [, masthead] = spanOf(corners.map(({ y }) => y));
    const aloft = corners.filter(({ y }) => y > 2.1);

    expect(masthead).toBeGreaterThan(3);
    expect(aloft.length).toBeGreaterThan(0);
    expect(Math.max(...aloft.map(({ x }) => x))).toBeLessThan(-1.5);
    expect(Math.max(...aloft.map(({ z }) => Math.abs(z)))).toBeLessThan(0.1);
  });

  it("flies a pennant from the mast that shows from either side", () => {
    const flat = facetsOf(built().hull).filter(({ corners }) =>
      corners.every(({ z }) => z === 0)
    );

    const [one, other] = flat;

    expect(flat).toHaveLength(2);
    expect(flat.filter((facet) => !isPainted(facet, TERRACOTTA))).toStrictEqual(
      []
    );
    expect(one && Math.abs(facingOf(one))).toBe(1);
    expect(one && other && facingOf(one) + facingOf(other)).toBe(0);
    // It streams aft of the mast, as it would under way.
    expect(
      Math.min(...flat.flatMap(({ corners }) => corners.map(({ x }) => x)))
    ).toBeLessThan(-2);
  });

  it("keeps its windows apart from the rest of it, as glass", () => {
    const { glass, hull } = built();
    const panes = facetsOf(glass);

    expect(panes.length).toBeGreaterThan(0);
    expect(panes.filter((pane) => !isPainted(pane, INDOORS))).toStrictEqual([]);
    expect(
      facetsOf(hull).filter((facet) => isPainted(facet, INDOORS))
    ).toStrictEqual([]);
  });

  it("has a window down each side of its cabin, and one looking ahead", () => {
    const panes = cornersOf(built().glass);
    const [low, high] = spanOf(panes.map(({ y }) => y));
    const [port, starboard] = spanOf(panes.map(({ z }) => z));
    const ahead = panes.filter(({ x, z }) => x > 0.75 && Math.abs(z) < 0.7);

    // Between the deck and the cabin's roof, and out at the cabin's walls.
    expect(low).toBeGreaterThan(0.72);
    expect(high).toBeLessThan(1.92);
    expect(starboard).toBeGreaterThan(0.8);
    expect(port).toBeCloseTo(-starboard);
    expect(ahead.length).toBeGreaterThan(0);
  });
});

import type { Point } from "../../world/map.ts";
import { hashUnit } from "../../world/random.ts";
import { inlandOf } from "./ground.ts";
import { METRES_PER_UNIT } from "./island.ts";
import { HAUNTS, TIDE_RUN } from "./layout.ts";
import type { Haunt } from "./layout.ts";
import { TAU, clamp, mix } from "./maths.ts";

/**
 * The fish in the sea about the island. They swim in schools, each going
 * round and round its own stretch of the shallows, and nothing about them
 * is kept from one moment to the next: where every fish is, and which way
 * it is headed, is worked out from the time alone. The schools off the Cove
 * are the ones Bigfish sits with; the rest are there to be seen.
 */

export const FISH_KINDS = ["silver", "amber", "blue", "gold"] as const;

export type FishKind = (typeof FISH_KINDS)[number];

/** How one kind of fish keeps together and gets about. */
interface Habit {
  /** How many there are in a school, fewest and most. */
  count: readonly [number, number];
  /** How far a school swims along the shore and out from it, in map units. */
  reach: readonly [along: number, out: number];
  /** How many seconds a school takes to go once round. */
  lap: number;
  /** How much of the way round a school is strung out over, from 0 to 1. */
  strung: number;
  /** How far under the water they swim, shallowest and deepest, in metres. */
  under: readonly [number, number];
  /** Whether one of them will jump clear of the water now and then. */
  leaps: boolean;
}

const HABITS: Readonly<Record<FishKind, Habit>> = {
  amber: {
    count: [5, 6],
    lap: 34,
    leaps: false,
    reach: [12, 5],
    strung: 0.2,
    under: [0.16, 0.24],
  },
  blue: {
    count: [3, 3],
    lap: 52,
    leaps: false,
    reach: [17, 6],
    strung: 0.16,
    under: [0.2, 0.28],
  },
  gold: {
    count: [6, 7],
    lap: 28,
    leaps: false,
    reach: [10, 4.5],
    strung: 0.24,
    under: [0.14, 0.22],
  },
  silver: {
    count: [9, 11],
    lap: 21,
    leaps: true,
    reach: [13, 5],
    strung: 0.3,
    under: [0.12, 0.2],
  },
};

export interface School {
  kind: FishKind;
  /** The middle of the water it keeps to, on the map. */
  home: Point;
  /** The way the shore runs there, as an angle on the map. */
  lie: number;
  /** How far it swims along the shore and out from it, in map units. */
  reach: readonly [along: number, out: number];
  /** How many fish are in it. */
  count: number;
  /** Which way round it goes: 1 or -1. */
  way: number;
  /**
   * How far in and out it follows the tide, in map units. Only where the
   * bed shelves gently does the water a school keeps to move with the sea.
   */
  follows: number;
  /**
   * How far out it stands off while the tide is low, in map units. Where
   * there is stone under the shallows, a falling sea leaves too little
   * water over it to swim in.
   */
  ebbs: number;
  seed: number;
}

/** How far apart the shore is felt for the way it runs, in map units. */
const FEEL = 3;

/** Which way is inland at a point, as a step of one map unit. */
const inlandFrom = (point: Point): Point => {
  const east =
    inlandOf({ x: point.x + FEEL, y: point.y }) -
    inlandOf({ x: point.x - FEEL, y: point.y });

  const south =
    inlandOf({ x: point.x, y: point.y + FEEL }) -
    inlandOf({ x: point.x, y: point.y - FEEL });

  const steep = Math.hypot(east, south) || 1;

  return { x: east / steep, y: south / steep };
};

/** How many times a school's home is nudged towards its own depth. */
const NUDGES = 6;

/** The point near another that is so far out from the shore. */
const offshore = (near: Point, out: number): Point => {
  let at = near;

  for (let nudge = 0; nudge < NUDGES; nudge += 1) {
    const inland = inlandFrom(at);
    const off = inlandOf(at) + out;
    at = { x: at.x - inland.x * off, y: at.y - inland.y * off };
  }

  return at;
};

interface Berth {
  kind: FishKind;
  /** Somewhere near the stretch of shore the school keeps to. */
  near: Point;
  /** How far out from the shore its middle is, in map units. */
  out: number;
}

/**
 * The schools round the island, going round it from the east by the south.
 * Each is as near the shore as the stone there lets it be: the slabs at the
 * water's edge and the shelves under the shallows reach a good way out, and
 * a fish that swam through one would give the game away.
 */
const BERTHS: readonly Berth[] = [
  { kind: "silver", near: { x: 902, y: 350 }, out: 27 },
  { kind: "gold", near: { x: 919, y: 520 }, out: 20 },
  { kind: "silver", near: { x: 838, y: 622 }, out: 27 },
  { kind: "amber", near: { x: 724, y: 657 }, out: 24 },
  { kind: "blue", near: { x: 565, y: 663 }, out: 27 },
  { kind: "silver", near: { x: 489, y: 659 }, out: 26 },
  { kind: "gold", near: { x: 203, y: 642 }, out: 27 },
  { kind: "amber", near: { x: 88, y: 507 }, out: 26 },
  { kind: "silver", near: { x: 71, y: 375 }, out: 26 },
  { kind: "blue", near: { x: 99, y: 222 }, out: 28 },
  { kind: "amber", near: { x: 220, y: 128 }, out: 28 },
  { kind: "silver", near: { x: 489, y: 35 }, out: 24 },
  { kind: "gold", near: { x: 721, y: 52 }, out: 29 },
  { kind: "amber", near: { x: 868, y: 223 }, out: 27 },
];

/** The kinds that swim off the Cove, where Bigfish can sit with them. */
const AT_THE_COVE: readonly FishKind[] = ["silver", "amber"];

/** How much of the Cove's haunt its schools swim along, and out across. */
const COVE_ALONG = 0.9;
const COVE_OUT = 0.46;

const countOf = (kind: FishKind, seed: number): number => {
  const [fewest, most] = HABITS[kind].count;

  return Math.round(mix(fewest, most, hashUnit(seed, 501)));
};

const wayOf = (seed: number): number => (hashUnit(seed, 502) < 0.5 ? -1 : 1);

/** How far out the schools round the island go to keep off the stone. */
const EBBS_OUT = 20;

/** How low the tide is, from -1 to 1, by the time they have gone that far. */
const EBBED_BY = -0.5;

const roundTheIsland = (): School[] =>
  BERTHS.map(({ kind, near, out }, index) => {
    const seed = index + 1;
    const home = offshore(near, out);
    const inland = inlandFrom(home);

    return {
      count: countOf(kind, seed),
      ebbs: EBBS_OUT,
      follows: 0,
      home,
      kind,
      // The shore runs across the way inland.
      lie: Math.atan2(inland.y, inland.x) + Math.PI / 2,
      reach: HABITS[kind].reach,
      seed,
      way: wayOf(seed),
    };
  });

/** The schools that keep to the Cove's haunt. */
const keepingTo = (haunt: Haunt): School[] =>
  AT_THE_COVE.map((kind, index) => {
    const seed = 101 + index;

    return {
      count: countOf(kind, seed),
      ebbs: 0,
      // The Cove's sand shelves gently, so its shallows come and go.
      follows: TIDE_RUN,
      home: haunt.at,
      kind,
      // The Cove looks south, so its shore runs east and west.
      lie: 0,
      reach: [haunt.reach * COVE_ALONG, haunt.reach * COVE_OUT],
      seed,
      // The two go round against each other, and pass twice a lap.
      way: index % 2 === 0 ? 1 : -1,
    };
  });

const offTheCove = (): School[] => {
  const haunt = HAUNTS.cove;

  return haunt ? keepingTo(haunt) : [];
};

/** The schools Bigfish sits with at the Cove, which are in its haunt. */
export const COVE_SCHOOLS: readonly School[] = offTheCove();

/** Every school in the sea. */
export const SCHOOLS: readonly School[] = [
  ...roundTheIsland(),
  ...COVE_SCHOOLS,
];

/** How many fish there are in all. */
export const FISH_COUNT = SCHOOLS.reduce(
  (total, school) => total + school.count,
  0
);

export interface Swimmer {
  /** Where it is, on the map. */
  at: Point;
  /** How high it is against the top of the water, in metres: under is less. */
  lift: number;
  /** The way it is headed, as an angle on the map. */
  heading: number;
  /** How far its nose is up, as an angle. It is level but in a leap. */
  pitch: number;
  /** Where the wave that runs down its body has got to, as an angle. */
  stroke: number;
  /** How big it is beside others of its kind. */
  size: number;
}

/** How far a school surges ahead and falls back, as a share of a lap. */
const SURGE = 0.03;

/** How far the innermost fish of a school keeps inside the outermost. */
const INNERMOST = 0.58;

/** How many times a second a fish's tail goes from side to side. */
const BEATS: Readonly<Record<FishKind, number>> = {
  amber: 1.7,
  blue: 1.1,
  gold: 2.2,
  silver: 2.8,
};

/** How long a leap lasts, in seconds, and how high it clears the water. */
const LEAP_SECONDS = 0.8;
const LEAP_HEIGHT = 0.34;

/** How long a fish goes between one leap and its next, in seconds. */
const LEAP_EVERY = [45, 120] as const;

/** How steeply a leaping fish may point up or down, as an angle. */
const STEEPEST = 1.15;

/** How far through a leap a fish is, from 0 to 1, or null if it is not. */
const leapOf = (
  school: School,
  own: number,
  seconds: number
): number | null => {
  if (!HABITS[school.kind].leaps) {
    return null;
  }

  const every = mix(LEAP_EVERY[0], LEAP_EVERY[1], hashUnit(own, 511));
  const into = (seconds + hashUnit(own, 512) * every) % every;

  return into < LEAP_SECONDS ? into / LEAP_SECONDS : null;
};

/**
 * Where one fish of a school is at a moment. The fish of a school go round
 * the same water one behind another, the inner ones on a tighter turn.
 * `tide` is how high the sea stands, from -1 to 1.
 */
export const swimmerAt = (
  school: School,
  index: number,
  seconds: number,
  tide = 0
): Swimmer => {
  const habit = HABITS[school.kind];
  const own = school.seed * 53 + index;
  const [along, out] = school.reach;

  const behind =
    ((index + hashUnit(own, 521) * 0.7) / school.count) * habit.strung;

  const inside = mix(INNERMOST, 1, hashUnit(own, 522));
  const surge = Math.sin(seconds * 0.19 + school.seed) * SURGE;

  const round =
    (school.way * (seconds / habit.lap + surge - behind) +
      hashUnit(school.seed, 523)) *
    TAU;

  const across = Math.cos(round) * along * inside;

  // Out from the shore, and in or out again with the tide.
  const off =
    Math.sin(round) * out * inside +
    clamp(tide / EBBED_BY, 0, 1) * school.ebbs -
    tide * school.follows;

  const turned = -Math.sin(round) * along * inside * school.way;
  const gone = Math.cos(round) * out * inside * school.way;
  const cos = Math.cos(school.lie);
  const sin = Math.sin(school.lie);
  const under = mix(habit.under[0], habit.under[1], hashUnit(own, 524));
  const leap = leapOf(school, own, seconds);

  // How fast it goes, in metres a second, to say how steep a leap is.
  const speed =
    ((Math.hypot(turned, gone) * TAU) / habit.lap) * METRES_PER_UNIT || 1;

  const rising =
    leap === null
      ? 0
      : ((LEAP_HEIGHT + under) * 4 * (1 - 2 * leap)) / LEAP_SECONDS;

  return {
    at: {
      x: school.home.x + across * cos - off * sin,
      y: school.home.y + across * sin + off * cos,
    },
    heading: Math.atan2(turned * sin + gone * cos, turned * cos - gone * sin),
    lift:
      leap === null
        ? -under
        : -under + (LEAP_HEIGHT + under) * 4 * leap * (1 - leap),
    pitch: clamp(Math.atan2(rising, speed), -STEEPEST, STEEPEST),
    size: mix(0.86, 1.14, hashUnit(own, 525)),
    stroke: (seconds * BEATS[school.kind] + hashUnit(own, 526)) * TAU,
  };
};

/** Where every fish in the sea is at a moment, school by school. */
export const swim = (seconds: number, tide = 0): Swimmer[] =>
  SCHOOLS.flatMap((school) =>
    Array.from({ length: school.count }, (_, index) =>
      swimmerAt(school, index, seconds, tide)
    )
  );

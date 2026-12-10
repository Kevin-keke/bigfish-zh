import type { ActivityKind } from "../../world/activities.ts";
import type { LandmarkId } from "../../world/landmarks.ts";
import { LANDMARKS, LANDMARK_IDS } from "../../world/landmarks.ts";
import type { PlaceId, Point } from "../../world/map.ts";
import { PLACES, PLACE_IDS } from "../../world/map.ts";
import { BED_AT } from "./bed.ts";
import { BED, METRES_PER_UNIT, PATCH, POOL, onJetty } from "./island.ts";

/**
 * Where things stand on the island, on the world's flat map: the buildings,
 * and the spot Bigfish steps over to for each thing Bigfish does. The world only
 * knows which place Bigfish is at; this is the staging on top of it.
 */

export interface Building {
  /** Its middle, on the map. */
  at: Point;
  /** The way its front looks, as a direction on the map. */
  front: Point;
  /** How wide it is across the front, and how deep, in map units. */
  width: number;
  depth: number;
}

const towards = (from: Point, to: Point): Point => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;

  return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
};

const SHED_AT: Point = { x: 733, y: 258 };
const CAFE_AT: Point = { x: 800, y: 398 };

/** The workshop at the Shed, open at the front, which looks at the place. */
export const SHED: Building = {
  at: SHED_AT,
  depth: 22,
  front: towards(SHED_AT, PLACES.shed),
  width: 32,
};

/** The Cafe, whose door and awning look at the place. */
export const CAFE: Building = {
  at: CAFE_AT,
  depth: 25,
  front: towards(CAFE_AT, PLACES.cafe),
  width: 38,
};

/**
 * A point given from a building's middle: `forward` out of its front and
 * `across` to the right of someone standing in it looking out.
 */
export const fromBuilding = (
  building: Building,
  forward: number,
  across: number
): Point => ({
  x: building.at.x + building.front.x * forward - building.front.y * across,
  y: building.at.y + building.front.y * forward + building.front.x * across,
});

/** How far a point is outside a building's walls, or 0 inside them. */
export const clearOf = (building: Building, point: Point): number => {
  const dx = point.x - building.at.x;
  const dy = point.y - building.at.y;
  const forward = Math.abs(dx * building.front.x + dy * building.front.y);
  const across = Math.abs(-dx * building.front.y + dy * building.front.x);

  return Math.hypot(
    Math.max(0, forward - building.depth / 2),
    Math.max(0, across - building.width / 2)
  );
};

/** The way the shelter at the Lookout opens, as an angle on the map. */
const SHELTER_FACES = 1.75;

/**
 * The shelter at the Lookout, as the ground it covers: a tiled roof on four
 * posts with a bench under it, a little way down the hill from the top. Its
 * bench looks south, over the rest of the island, and the end of it
 * towards the top of the hill is the way in.
 */
export const SHELTER: Building = {
  at: { x: 630, y: 127 },
  depth: 9,
  front: { x: Math.cos(SHELTER_FACES), y: Math.sin(SHELTER_FACES) },
  width: 12,
};

/**
 * The table out the front of the Cafe: how far across the front it stands,
 * and how far out from the wall, in map units.
 */
export const CAFE_TABLE = { across: 3.75, out: 6.75 } as const;

/** The table out the front of the Cafe, on the map. */
export const CAFE_TABLE_AT: Point = fromBuilding(
  CAFE,
  CAFE.depth / 2 + CAFE_TABLE.out,
  CAFE_TABLE.across
);

/** How far the parasol over the Cafe's table reaches from its pole. */
export const CAFE_SHADE = 6.5;

/** A thing set down on the map, and the way it is turned. */
export interface Set {
  at: Point;
  /** The way it faces, as an angle on the map. */
  towards: number;
}

/** The beach parasol at the Cove. Its towel lies on the side it faces. */
export const PARASOL: Set = { at: { x: 262, y: 520 }, towards: 0.6 };

/** How far the parasol at the Cove reaches from its middle. */
export const PARASOL_SHADE = 6.25;

/** How far from its pole the middle of the towel under it lies. */
export const TOWEL_OUT = 5.5;

/** A point out from the parasol at the Cove, on the side it faces. */
const fromParasol = (out: number): Point => ({
  x: PARASOL.at.x + Math.cos(PARASOL.towards) * out,
  y: PARASOL.at.y + Math.sin(PARASOL.towards) * out,
});

/** The middle of the towel under the parasol, where Bigfish sits at the Cove. */
export const TOWEL_AT: Point = fromParasol(TOWEL_OUT);

/** The post with the flag on it, up at the Lookout. */
export const FLAG_AT: Point = { x: 612, y: 108 };

/** Where the ferry ties up, alongside the far end of the jetty. */
export const FERRY_BERTH: Point = onJetty(86, -17);

/**
 * Where the ferry comes in from, far out and off to one side: the way
 * straight out from the jetty has an islet in it.
 */
export const FERRY_OFFING: Point = onJetty(1900, 500);

/**
 * What the ferry steers by, straight out from its berth. It comes round
 * towards this, so that it is in line with the jetty by the time it ties up.
 */
export const FERRY_LINE_UP: Point = onJetty(226, -17);

/** Where a paper boat drifts about, on the water beside the jetty. */
export const PAPER_BOAT_AT: Point = onJetty(38, 27);

export interface Stand {
  /** Where Bigfish stands. */
  at: Point;
  /** What Bigfish looks at from there. */
  facing: Point;
}

/** The radio on the Cafe's counter. */
export const RADIO_AT: Point = fromBuilding(CAFE, CAFE.depth / 2 + 1, -10);

/** A part of a building's roof that reaches out past its walls. */
const reaching = (
  building: Building,
  [back, fore]: readonly [number, number],
  [left, right]: readonly [number, number]
): Building => ({
  at: fromBuilding(building, (back + fore) / 2, (left + right) / 2),
  depth: fore - back,
  front: building.front,
  width: right - left,
});

/**
 * The tarp pitched over Bigfish's bed in the Hollow, as the ground it covers.
 * Its high side, the front, looks south, and it reaches further that way
 * than the bed does: there is dry ground to sit on in front of the cushion.
 * It stops short of the track on its east side.
 */
export const TARP: Building = {
  at: { x: BED_AT.x - 2, y: BED_AT.y + 3.5 },
  depth: 21,
  front: { x: 0, y: 1 },
  width: 22,
};

/** What stands in the open to keep the rain off, with no walls to it. */
export const COVERS: readonly Building[] = [TARP, SHELTER];

/**
 * How far out past the edge of a roof the ground is kept dry, in map units.
 */
export const EAVES = 2.5;

/**
 * The ground a parasol keeps dry, about its middle. It is drawn in by the
 * eaves, which are counted again when the rain is kept off it.
 */
const shadeOf = (middle: Point, reach: number): Building => ({
  at: middle,
  depth: (reach - EAVES) * 2,
  front: { x: 0, y: 1 },
  width: (reach - EAVES) * 2,
});

/**
 * Everything with a roof over it, as the ground it covers: the Shed, the
 * Cafe, the awning over the Cafe's counter, the lean-to at its side, each
 * cover and the two parasols. The rain stays off what is under them.
 */
export const ROOFS: readonly Building[] = [
  SHED,
  CAFE,
  reaching(CAFE, [CAFE.depth / 2, CAFE.depth / 2 + 6.5], [-18, -2]),
  reaching(CAFE, [-4.5, 10.5], [CAFE.width / 2, CAFE.width / 2 + 16.5]),
  ...COVERS,
  shadeOf(CAFE_TABLE_AT, CAFE_SHADE),
  shadeOf(fromParasol(0.85), PARASOL_SHADE),
];

/** The old computer under the lean-to at the side of the Cafe. */
export const COMPUTER_AT: Point = fromBuilding(CAFE, 3, CAFE.width / 2 + 5);

/**
 * The fire at the Leafy Patch, with a pot hung over it. It is straight
 * ahead of Bigfish at the spot Bigfish eats from, a few steps into the leaves.
 */
export const HEARTH_AT: Point = { x: 379, y: 195 };

/** The workbench in the Shed, which Bigfish stands at the end of. */
export const BENCH_AT: Point = fromBuilding(SHED, 2, 6.5);

const SHED_SPOT: Stand = {
  at: fromBuilding(SHED, 2, -1),
  facing: BENCH_AT,
};

/**
 * Where Bigfish lies on the bed. Bigfish's nose reaches further forward than the
 * rump does back, so the spot is a little short of the cushion's middle, and
 * it is the whole of Bigfish that lies in the middle of it.
 */
const BED_SPOT: Stand = {
  at: { x: BED_AT.x - 1.1, y: BED_AT.y },
  facing: PLACES.hollow,
};

/** Where Bigfish stands to eat: a few steps into the leaves, with the fire beyond. */
const EAT_SPOT: Stand = { at: { x: 386, y: 207 }, facing: PATCH };

/** How far ahead of its feet Bigfish's nose comes down to eat, in metres. */
const NOSE_DOWN = 0.74;

/** A point so far from where something stands, towards what it faces. */
const aheadOf = ({ at, facing }: Stand, metres: number): Point => {
  const far = Math.hypot(facing.x - at.x, facing.y - at.y);
  const by = metres / METRES_PER_UNIT / far;

  return {
    x: at.x + (facing.x - at.x) * by,
    y: at.y + (facing.y - at.y) * by,
  };
};

/**
 * Bigfish's bowl: on the ground just where Bigfish's nose comes down at the
 * spot Bigfish eats from, so that it is the bowl Bigfish eats out of.
 */
export const BOWL_AT: Point = aheadOf(EAT_SPOT, NOSE_DOWN);

/** The spot each thing Bigfish does happens at, where it is not the place. */
export const SPOTS: Readonly<Partial<Record<ActivityKind, Stand>>> = {
  browsing: {
    at: fromBuilding(CAFE, 3, CAFE.width / 2 + 12),
    facing: COMPUTER_AT,
  },
  drink: { at: { x: 508, y: 405 }, facing: POOL },
  eat: EAT_SPOT,
  gaze: { at: { x: 594, y: 114 }, facing: { x: 720, y: 96 } },
  greet: { at: onJetty(72, 0), facing: onJetty(72, -17) },
  listen: {
    at: fromBuilding(CAFE, CAFE.depth / 2 + 9, -10),
    facing: RADIO_AT,
  },
  making: SHED_SPOT,
  nap: BED_SPOT,
  paddle: { at: { x: 300, y: 590 }, facing: { x: 300, y: 700 } },
  sleeping: BED_SPOT,
  tinker: SHED_SPOT,
};

/**
 * What Bigfish looks at when standing at a place with nothing in particular
 * to do: the thing the place is for.
 */
export const OUTLOOK: Readonly<Record<PlaceId, Point>> = {
  cove: { x: 300, y: 700 },
  hollow: BED,
  jetty: { x: 800, y: 647 },
  lookout: FLAG_AT,
  cafe: CAFE_AT,
  patch: PATCH,
  shed: SHED_AT,
  soak: POOL,
};

/** Somewhere to sit down at a place. */
export interface Seat extends Stand {
  /** Whether there is something over it that keeps the rain off. */
  covered: boolean;
}

/** How far from the middle of the Cafe's table Bigfish sits, in map units. */
const AT_TABLE = 4.75;

/**
 * Where Bigfish sits down at each place with nothing in particular to do. Five
 * of them have something overhead, and the other three are out in the open.
 */
export const SEATS: Readonly<Record<PlaceId, Seat>> = {
  // At the table out the front, on the side of it nearest the hatch.
  cafe: {
    at: fromBuilding(
      CAFE,
      CAFE.depth / 2 + CAFE_TABLE.out,
      CAFE_TABLE.across - AT_TABLE
    ),
    covered: true,
    facing: CAFE_TABLE_AT,
  },
  // On the towel under the parasol, looking out to sea.
  cove: { at: TOWEL_AT, covered: true, facing: OUTLOOK.cove },
  // On the mat in front of the bed, under the tarp, looking out at the track.
  hollow: {
    at: fromBuilding(TARP, 6.25, -1.5),
    covered: true,
    facing: fromBuilding(TARP, 6.25, -60),
  },
  // On the planks of the jetty, between two of its posts, looking out to sea.
  jetty: { at: onJetty(39, -3), covered: false, facing: onJetty(200, -3) },
  // Under the shelter, looking out of it, and far enough in front of its
  // bench that Bigfish's rump, which is 0.73 m behind it, is clear of the seat.
  lookout: {
    at: fromBuilding(SHELTER, 2.75, 0),
    covered: true,
    facing: fromBuilding(SHELTER, 60, 0),
  },
  // By the fire.
  patch: { at: { x: 390, y: 201 }, covered: false, facing: HEARTH_AT },
  // Just inside the open front of the Shed, across from the workbench.
  shed: {
    at: fromBuilding(SHED, 6, -7),
    covered: true,
    facing: fromBuilding(SHED, 6, 6.5),
  },
  // On the bank, back from the water, looking over the pool.
  soak: { at: { x: 534, y: 401 }, covered: false, facing: POOL },
};

/**
 * Somewhere the animals that live beside a place keep to. The world only
 * says which animals live beside which place; this is where they are.
 */
export interface Haunt {
  /** The middle of the ground they keep to, on the map. */
  at: Point;
  /** How far from the middle they stray, in map units. */
  reach: number;
  /** Where Bigfish sits to watch them. */
  from: Point;
}

export const HAUNTS: Readonly<Partial<Record<PlaceId, Haunt>>> = {
  // On the open ground off the Cafe's front corner, a hop from the table.
  cafe: { at: { x: 797, y: 434 }, from: { x: 783, y: 434 }, reach: 9 },
  // In the shallows, where the fish are, watched from the water's edge.
  cove: { at: { x: 284, y: 597 }, from: { x: 286, y: 570 }, reach: 12 },
  // In the damp ground under the tea-trees.
  hollow: { at: { x: 244, y: 316 }, from: { x: 233, y: 307 }, reach: 9 },
  // On the level top of the hill, with the island laid out beyond.
  lookout: { at: { x: 582, y: 146 }, from: { x: 585, y: 131 }, reach: 10 },
  // In the meadow, a hop from the leaves.
  patch: { at: { x: 372, y: 250 }, from: { x: 386, y: 238 }, reach: 13 },
  // In the long grass between the two tracks.
  shed: { at: { x: 690, y: 310 }, from: { x: 695, y: 294 }, reach: 12 },
  // On the bank at the near end of the pool.
  soak: { at: { x: 479, y: 409 }, from: { x: 487, y: 401 }, reach: 7 },
};

/**
 * How far a point is outside the nearest haunt, in map units. Nothing or
 * less means it is inside one.
 */
export const outsideHaunts = (point: Point): number => {
  let least = Number.POSITIVE_INFINITY;

  for (const haunt of Object.values(HAUNTS)) {
    least = Math.min(
      least,
      Math.hypot(point.x - haunt.at.x, point.y - haunt.at.y) - haunt.reach
    );
  }

  return least;
};

/**
 * How far up the Cove's sand the water's edge comes between the middle of
 * the tide and the highest there is, in map units. It goes as far down it
 * at the lowest. The sand there shelves so gently that the edge moves a
 * long way; everywhere else the shore is too steep for it to show.
 */
export const TIDE_RUN = 18;

/** A point on the Cove's sand, moved up or down it as far as the tide is. */
const withTide = (point: Point, tide: number): Point => ({
  x: point.x,
  y: point.y - tide * TIDE_RUN,
});

/**
 * Where Bigfish paddles at the Cove: as deep in the water wherever the tide
 * has it. `tide` is how high the sea stands, from -1 to 1.
 */
const paddlingAt = (spot: Stand, tide: number): Stand =>
  tide === 0
    ? spot
    : { at: withTide(spot.at, tide), facing: withTide(spot.facing, tide) };

/**
 * A place's haunt, with the tide where it is. The Cove's is the shallows
 * and the water's edge they are watched from, and both go up and down the
 * sand with the sea.
 */
export const hauntAt = (place: PlaceId, tide = 0): Haunt | undefined => {
  const haunt = HAUNTS[place];

  if (!haunt || place !== "cove" || tide === 0) {
    return haunt;
  }

  return {
    at: withTide(haunt.at, tide),
    from: withTide(haunt.from, tide),
    reach: haunt.reach,
  };
};

/** How near to the spot it is watched from counts as being sat there. */
const SAT_WITHIN = 3;

/**
 * The haunt Bigfish is sat watching from a point on the map, if any. `tide`
 * is how high the sea stands, from -1 to 1.
 */
export const hauntWatchedFrom = (
  point: Point,
  tide = 0
): { place: PlaceId; haunt: Haunt } | null => {
  for (const place of PLACE_IDS) {
    const haunt = hauntAt(place, tide);

    if (
      haunt &&
      Math.hypot(point.x - haunt.from.x, point.y - haunt.from.y) < SAT_WITHIN
    ) {
      return { haunt, place };
    }
  }

  return null;
};

/**
 * What Bigfish comes in out of the rain to do, where the place's seat has
 * something over it: the things with nothing to keep Bigfish out in the open.
 */
const UNDER_COVER: ReadonlySet<ActivityKind> = new Set([
  "gaze",
  "idle",
  "listen",
]);

/**
 * Where Bigfish sits out of the rain to do a thing at a place, or null where
 * there is nothing overhead or the thing cannot be done sat down.
 */
export const shelterFor = (kind: ActivityKind, place: PlaceId): Seat | null => {
  const seat = SEATS[place];

  return seat.covered && UNDER_COVER.has(kind) ? seat : null;
};

/**
 * The spot Bigfish steps over to for a thing done at a place, or null where
 * it is done at the place itself. Bigfish waits sat down at the place's seat.
 * `tide` is how high the sea stands, from -1 to 1: what is done at the
 * water's edge follows it up and down the sand.
 */
export const standFor = (
  kind: ActivityKind,
  place: PlaceId,
  tide = 0
): Stand | null => {
  if (kind === "waiting" || kind === "thinking") {
    return SEATS[place];
  }

  if (kind === "paddle" && SPOTS.paddle) {
    return paddlingAt(SPOTS.paddle, tide);
  }

  if (kind === "wandering") {
    return WANDERS[place];
  }

  if (kind !== "watching") {
    return SPOTS[kind] ?? null;
  }

  const haunt = hauntAt(place, tide);

  return haunt ? { at: haunt.from, facing: haunt.at } : null;
};

/**
 * The middle of the rock pools, low on the Cove's sand. They are far
 * enough down it to be under the sea but when the tide is well out.
 */
export const ROCK_POOLS_AT: Point = { x: 327, y: 589 };

/**
 * What Bigfish looks at from each landmark. The world says where Bigfish
 * stands at one; this is the thing itself, a step or two off.
 */
const LANDMARK_FACES: Readonly<Record<LandmarkId, Point>> = {
  // Out to sea, with the bench at Bigfish's back.
  bench: { x: 932, y: 601 },
  // The boat, pulled up on the sand.
  boat: { x: 246, y: 548 },
  // The pile of stones.
  cairn: { x: 626, y: 102 },
  // The middle one of the three.
  hives: { x: 574, y: 370 },
  // The tree the ladder leans on, in among the rows.
  orchard: { x: 380, y: 322 },
  // The biggest of the rocks, a step further down the sand.
  pools: ROCK_POOLS_AT,
  // The middle of the run of wall.
  wall: { x: 298, y: 261 },
};

/** Where Bigfish stands at each landmark, and what Bigfish looks at from there. */
export const LANDMARK_STANDS: Readonly<Record<LandmarkId, Stand>> = {
  bench: { at: LANDMARKS.bench, facing: LANDMARK_FACES.bench },
  boat: { at: LANDMARKS.boat, facing: LANDMARK_FACES.boat },
  cairn: { at: LANDMARKS.cairn, facing: LANDMARK_FACES.cairn },
  hives: { at: LANDMARKS.hives, facing: LANDMARK_FACES.hives },
  orchard: { at: LANDMARKS.orchard, facing: LANDMARK_FACES.orchard },
  pools: { at: LANDMARKS.pools, facing: LANDMARK_FACES.pools },
  wall: { at: LANDMARKS.wall, facing: LANDMARK_FACES.wall },
};

/** How far along the way out to a landmark a wander that finds nothing gets. */
const TURNS_BACK = 0.45;

/** A point part of the way from one to another. */
const partWay = (from: Point, to: Point, share: number): Point => ({
  x: from.x + (to.x - from.x) * share,
  y: from.y + (to.y - from.y) * share,
});

/**
 * Where a wander that goes nowhere in particular takes Bigfish from each
 * place: part of the way towards its landmark for most, and to the washing
 * line, the stacked barrels and the stores on the shore for the rest.
 */
export const WANDERS: Readonly<Record<PlaceId, Stand>> = {
  cafe: {
    at: fromBuilding(CAFE, 13, -24),
    facing: fromBuilding(CAFE, 3, -24),
  },
  cove: {
    at: partWay(PLACES.cove, LANDMARKS.boat, TURNS_BACK),
    facing: LANDMARKS.boat,
  },
  hollow: {
    at: partWay(PLACES.hollow, LANDMARKS.wall, TURNS_BACK),
    facing: LANDMARKS.wall,
  },
  // Down to the barrels and crates stacked where the jetty leaves the shore.
  jetty: { at: { x: 846, y: 571 }, facing: onJetty(-9, 16) },
  // Along the top of the hill, on the side of the flag away from the shelter.
  lookout: { at: { x: 600, y: 98 }, facing: LANDMARKS.cairn },
  patch: {
    at: partWay(PLACES.patch, LANDMARKS.orchard, TURNS_BACK),
    facing: LANDMARKS.orchard,
  },
  shed: { at: { x: 702, y: 240 }, facing: { x: 722, y: 225 } },
  soak: {
    at: partWay(PLACES.soak, LANDMARKS.hives, TURNS_BACK),
    facing: LANDMARKS.hives,
  },
};

/** Every spot Bigfish steps over to, for whatever it is. */
export const STANDS: readonly Stand[] = [
  ...Object.values(SPOTS),
  ...PLACE_IDS.flatMap((place) => standFor("watching", place) ?? []),
  ...PLACE_IDS.map((place) => SEATS[place]),
  ...LANDMARK_IDS.map((id) => LANDMARK_STANDS[id]),
  ...PLACE_IDS.map((place) => WANDERS[place]),
];

/** How far a point is from the nearest spot Bigfish steps over to. */
export const offStands = (point: Point): number => {
  let least = Number.POSITIVE_INFINITY;

  for (const { at } of STANDS) {
    least = Math.min(least, Math.hypot(point.x - at.x, point.y - at.y));
  }

  return least;
};

/**
 * Where the letterbox stands: beside the paving at the Hollow, a few steps
 * from the bed, and what it has its mouth towards, which is the camp.
 */
export const LETTERBOX_AT: Stand = {
  at: { x: PLACES.hollow.x + 7, y: PLACES.hollow.y - 13 },
  facing: { x: PLACES.hollow.x + 1, y: PLACES.hollow.y + 9 },
};

/** How far from a place the things visitors leave there lie, on the map. */
const GIFT_STEP: Point = { x: 9, y: -9 };

/** Where the things visitors leave lie, at each place. */
export const GIFTS_AT: Readonly<Record<PlaceId, Point>> = {
  cove: { x: PLACES.cove.x + GIFT_STEP.x, y: PLACES.cove.y + GIFT_STEP.y },
  hollow: {
    x: PLACES.hollow.x + GIFT_STEP.x,
    y: PLACES.hollow.y + GIFT_STEP.y,
  },
  jetty: { x: PLACES.jetty.x - 12, y: PLACES.jetty.y - 4 },
  lookout: { x: PLACES.lookout.x + 2, y: PLACES.lookout.y + 9 },
  cafe: {
    x: PLACES.cafe.x + GIFT_STEP.x,
    y: PLACES.cafe.y + GIFT_STEP.y,
  },
  patch: { x: PLACES.patch.x + GIFT_STEP.x, y: PLACES.patch.y + GIFT_STEP.y },
  shed: { x: PLACES.shed.x + 2, y: PLACES.shed.y + 11 },
  soak: { x: PLACES.soak.x + GIFT_STEP.x, y: PLACES.soak.y + GIFT_STEP.y },
};

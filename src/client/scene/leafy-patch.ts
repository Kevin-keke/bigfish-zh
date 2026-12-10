import type { Point } from "../../world/map.ts";
import { hashUnit } from "../../world/random.ts";
import type { Berries, Gourds } from "../../world/year.ts";
import { PATCH } from "./island.ts";
import {
  add,
  beam,
  blob,
  box,
  createForm,
  facingOut,
  levelRing,
  loft,
  roundOutline,
  slab,
  triangle,
} from "./kit.ts";
import type { Form, Vec } from "./kit.ts";
import { BOWL_AT, HEARTH_AT, SPOTS } from "./layout.ts";
import { TAU } from "./maths.ts";
import {
  BERRY,
  BERRY_DARK,
  BOAT_BLUE,
  CABBAGE,
  CANVAS,
  CHARRED,
  EMBER,
  DAISY,
  GOURD,
  GOURD_PALE,
  GOURD_UNRIPE,
  IRON,
  LAMP_GLASS,
  LEAF,
  LEAF_DARK,
  MYRTLE,
  OLIVE_DARK,
  STEW,
  STONE,
  STONE_FACE,
  STRAW,
  TIMBER_DARK,
  TIMBER_PALE,
  TRUNK,
  blend,
  shade,
  vary,
} from "./palette.ts";
import type { Rgb } from "./palette.ts";
import { growLeafy, growShrub } from "./plants.ts";
import type { ShrubLook } from "./plants.ts";
import { boulder, pot } from "./props.ts";
import { createPiece, onGround, setDown } from "./site.ts";
import type { Piece, Site } from "./site.ts";

/**
 * The Leafy Patch: a bed of soft leaves inside a fence, and what makes it
 * somewhere to eat. Berry bushes grow along the fence, cabbages and gourds
 * in the bed, and a pot hangs over a small fire in a ring of stones.
 */

const between = (low: number, high: number, chance: number): number =>
  low + (high - low) * chance;

/** A spot in the patch: how far round it, and how far out from its middle. */
const inPatch = (round: number, out: number): Point => ({
  x: PATCH.x + Math.cos(round) * out * PATCH.radiusX,
  y: PATCH.y + Math.sin(round) * out * PATCH.radiusY,
});

interface Bush {
  /** How far round the patch it grows, as a share of a half turn. */
  round: number;
  /** How far it reaches from its middle, in metres. */
  size: number;
  berries: Rgb;
}

/** The berry bushes, along the inside of the fence from west to east. */
const BUSHES: readonly Bush[] = [
  { berries: BERRY, round: 1.13, size: 0.62 },
  { berries: BERRY_DARK, round: 1.27, size: 0.8 },
  { berries: BERRY, round: 1.43, size: 0.7 },
  { berries: BERRY_DARK, round: 1.57, size: 0.86 },
  { berries: BERRY, round: 1.68, size: 0.74 },
  { berries: BERRY_DARK, round: 1.79, size: 0.66 },
  { berries: BERRY, round: 1.9, size: 0.8 },
];

/** How far out from the middle of the patch the bushes grow. */
const BUSHES_OUT = 1.1;

/** A bush as it is at the time of year: in flower, in fruit or neither. */
const bushLook = (bush: Bush, index: number, berries: Berries): ShrubLook => {
  const look: ShrubLook = {
    leaves: [shade(MYRTLE, 0.86), blend(MYRTLE, LEAF, 0.35)],
    seed: 700 + index * 13,
    size: bush.size,
  };

  if (berries === "ripe") {
    look.berries = bush.berries;
  }

  if (berries === "flower") {
    look.bloom = DAISY;
  }

  return look;
};

const growBushes = (site: Site): void => {
  for (const [index, bush] of BUSHES.entries()) {
    growShrub(
      site.growing,
      onGround(site, inPatch(bush.round * Math.PI, BUSHES_OUT)),
      bushLook(bush, index, site.year.berries)
    );
  }
};

/** The row of cabbages: where it starts and ends, and how many are in it. */
const CABBAGES_FROM: Point = { x: 357, y: 195 };
const CABBAGES_TO: Point = { x: 373, y: 185 };
const CABBAGES = 6;

/** Where each cabbage grows. */
const CABBAGE_ROW: readonly Point[] = Array.from(
  { length: CABBAGES },
  (_, index) => {
    const share = index / (CABBAGES - 1);

    return {
      x: CABBAGES_FROM.x + (CABBAGES_TO.x - CABBAGES_FROM.x) * share,
      y: CABBAGES_FROM.y + (CABBAGES_TO.y - CABBAGES_FROM.y) * share,
    };
  }
);

interface Gourd extends Point {
  /** How far it reaches from its middle, in metres. */
  size: number;
  colour: Rgb;
}

/** The gourds, lying where they grew at the east end of the bed. */
const GOURDS: readonly Gourd[] = [
  { colour: GOURD, size: 0.27, x: 391, y: 186 },
  { colour: GOURD_PALE, size: 0.19, x: 394.5, y: 188.5 },
  { colour: GOURD, size: 0.22, x: 389.5, y: 190 },
  { colour: GOURD, size: 0.16, x: 396, y: 184.5 },
  { colour: GOURD_PALE, size: 0.24, x: 364, y: 180 },
];

/** A gourd as rings up from the ground: [height, reach], for a size of 1. */
const GOURD_RINGS: readonly (readonly [number, number])[] = [
  [0, 0.42],
  [0.22, 0.88],
  [0.55, 1],
  [0.88, 0.82],
  [1.06, 0.34],
];

const GOURD_SIDES = 8;

/** A gourd with ribs down it and a stalk on top. */
const gourd = (
  into: Form,
  [x, y, z]: Vec,
  size: number,
  seed: number,
  colour: Rgb
): void => {
  const part = createForm();
  const turn = hashUnit(seed, 1);

  loft(
    part,
    GOURD_RINGS.map(([height, reach]) =>
      levelRing([x, y + height * size, z], reach * size, reach * size, {
        sides: GOURD_SIDES,
        turn,
      })
    ),
    {
      end: shade(colour, 0.9),
      side: (ring, side) =>
        vary(shade(colour, side % 2 === 0 ? 1.04 : 0.9), ring * 0.37, 0.04),
    }
  );
  add(into, facingOut(part));
  box(
    into,
    [x, y + size * 1.04, z],
    [size * 0.2, size * 0.3, size * 0.2],
    OLIVE_DARK,
    turn * TAU
  );
};

/** How big the gourds are at each time of the year, as a share of full grown. */
const GOURD_GROWN: Readonly<Record<Gourds, number>> = {
  growing: 0.45,
  none: 0,
  ripe: 1,
};

/** How far a cabbage's head reaches, in metres. */
const CABBAGE_SIZE = 0.17;

const growCrops = (site: Site): void => {
  for (const [index, at] of CABBAGE_ROW.entries()) {
    const [x, y, z] = onGround(site, at);
    const size = CABBAGE_SIZE * between(0.85, 1.15, hashUnit(index, 21));

    blob(site.solid, [x, y + size * 0.72, z], {
      colour: (chance) => vary(CABBAGE, chance, 0.07),
      radius: [size, size * 0.86, size],
      roughness: 0.14,
      seed: 520 + index,
    });
    // The loose leaves round the head, which the wind does move.
    growLeafy(
      site.growing,
      [x, y, z],
      size * 2.1,
      560 + index,
      blend(LEAF, CABBAGE, 0.45)
    );
  }

  const grown = GOURD_GROWN[site.year.gourds];

  // Before they are up there is nothing of them to see, vine and all.
  if (grown === 0) {
    return;
  }

  for (const [index, at] of GOURDS.entries()) {
    const spot = onGround(site, at);

    gourd(
      site.solid,
      spot,
      at.size * grown,
      600 + index,
      grown < 1 ? GOURD_UNRIPE : at.colour
    );
    // The leaves of the vine it grew on.
    growLeafy(
      site.growing,
      onGround(site, { x: at.x + 1.6, y: at.y - 1.4 }),
      0.42,
      640 + index,
      shade(LEAF_DARK, 0.94)
    );
  }
};

/** How many plants make up the bed of leaves. */
const LEAVES = 54;

/** How far the leaves keep from the fire, and from what else grows here. */
const OFF_HEARTH = 5.5;
const OFF_CROPS = 2.4;

/** How far they keep from Bigfish's bowl, so that none grows through it. */
const OFF_BOWL = 3;

const CROPS: readonly Point[] = [...CABBAGE_ROW, ...GOURDS];

/** Whether a leafy plant has room at a spot in the bed. */
const roomForLeaves = (at: Point): boolean =>
  Math.hypot(at.x - HEARTH_AT.x, at.y - HEARTH_AT.y) > OFF_HEARTH &&
  Math.hypot(at.x - BOWL_AT.x, at.y - BOWL_AT.y) > OFF_BOWL &&
  CROPS.every((crop) => Math.hypot(at.x - crop.x, at.y - crop.y) > OFF_CROPS);

const growLeaves = (site: Site): void => {
  for (let index = 0; index < LEAVES; index += 1) {
    const roll = (turn: number): number => hashUnit(index + 301, turn);
    const at = inPatch(roll(1) * TAU, Math.sqrt(roll(2)) * 0.96);

    if (roomForLeaves(at)) {
      growLeafy(
        site.growing,
        onGround(site, at),
        0.3 + roll(3) * 0.3,
        index + 40,
        blend(LEAF_DARK, LEAF, roll(4))
      );
    }
  }
};

/**
 * The fire and the pot are built about the middle of the fire, on the
 * ground, in metres.
 */

/** How far out the ring of stones is, and how many stones are in it. */
const RING_OUT = 0.5;
const RING_STONES = 8;

/** How high the fire's light comes from. */
const FIRELIGHT = 0.55;

/** How far out the three poles stand, and how high they meet. */
const POLES_OUT = 0.68;
const POLES_MEET = 1.18;

/** How high the pot's foot hangs, and how far its belly reaches. */
const POT_FOOT = 0.36;
const POT_REACH = 0.27;

/** The pot as rings up from its foot: [height, reach], in metres. */
const POT_RINGS: readonly (readonly [number, number])[] = [
  [0, 0.11],
  [0.04, 0.2],
  [0.15, POT_REACH],
  [0.25, 0.25],
  [0.3, 0.21],
  [0.32, 0.24],
  [0.32, 0.2],
];

const POT_RIM = 0.32;
const POT_SIDES = 8;

/** The stones the fire is laid in, and the fire. */
const layFire = (piece: Piece): void => {
  slab(piece.solid, roundOutline([0, 0], 0.66, 7), [-0.04, 0.025], {
    bevel: 0.03,
    side: STONE_FACE,
    top: shade(STONE, 0.93),
  });

  for (let stone = 0; stone < RING_STONES; stone += 1) {
    const round = ((stone + hashUnit(stone, 31) * 0.5) / RING_STONES) * TAU;
    boulder(
      piece.solid,
      [Math.cos(round) * RING_OUT, 0, Math.sin(round) * RING_OUT],
      between(0.12, 0.17, hashUnit(stone, 33)),
      900 + stone
    );
  }

  // Three burnt logs laid across one another, and the embers under them.
  for (let log = 0; log < 3; log += 1) {
    const round = (log / 3) * TAU - 0.1;
    beam(
      piece.solid,
      [Math.cos(round) * 0.32, 0.06, Math.sin(round) * 0.32],
      [-Math.cos(round) * 0.14, 0.16, -Math.sin(round) * 0.14],
      0.075,
      vary(CHARRED, log * 0.4, 0.08)
    );
  }

  box(piece.glass, [0, 0.02, 0], [0.3, 0.07, 0.3], EMBER, 0.5);
  beam(piece.glass, [0.03, 0.08, -0.02], [0.05, 0.3, 0], [0.13, 0.01], EMBER);
  beam(
    piece.glass,
    [-0.07, 0.08, 0.05],
    [-0.09, 0.22, 0.06],
    [0.09, 0.01],
    blend(EMBER, LAMP_GLASS, 0.5)
  );
  // Its light comes from up inside the pot. A lamp down among the embers
  // would burn the stones white, and one above the pot would burn the ladle.
  piece.lamps.push([0, FIRELIGHT, 0]);
};

/** The pot, hung from three poles by a chain, with a ladle left in it. */
const hangPot = (piece: Piece): void => {
  for (let pole = 0; pole < 3; pole += 1) {
    const round = (pole / 3) * TAU + 0.4;
    const [x, z] = [Math.cos(round), Math.sin(round)];
    beam(
      piece.solid,
      [x * POLES_OUT, -0.05, z * POLES_OUT],
      [-x * 0.07, POLES_MEET + 0.1, -z * 0.07],
      [0.06, 0.045],
      vary(TIMBER_DARK, pole * 0.3, 0.07)
    );
  }

  // The cord that binds the poles, and the chain down from it.
  box(piece.solid, [0, POLES_MEET - 0.07, 0], [0.11, 0.07, 0.11], STRAW, 0.6);
  const rim = POT_FOOT + POT_RIM;
  const hook = rim + 0.2;
  beam(piece.solid, [0, POLES_MEET - 0.07, 0], [0, hook, 0], 0.02, IRON);

  for (const side of [-1, 1]) {
    beam(piece.solid, [side * 0.21, rim, 0], [0, hook, 0], 0.02, IRON);
  }

  const body = createForm();
  loft(
    body,
    POT_RINGS.map(([height, reach]) =>
      levelRing([0, POT_FOOT + height, 0], reach, reach, { sides: POT_SIDES })
    ),
    {
      side: (ring, side) => vary(IRON, hashUnit(ring + 1, side), 0.05),
      start: shade(IRON, 0.8),
    }
  );
  add(piece.solid, facingOut(body));

  // What is cooking, and the ladle standing in it.
  slab(
    piece.solid,
    roundOutline([0, 0], 0.2, POT_SIDES),
    [rim - 0.1, rim - 0.035],
    {
      side: STEW,
      top: STEW,
    }
  );
  beam(
    piece.solid,
    [0.04, rim - 0.06, 0.05],
    [0.26, rim + 0.26, 0.2],
    0.03,
    TIMBER_PALE
  );
};

/** Where the stump stands: beside the fire, and clear of the view of it. */
const STUMP: Vec = [-0.95, 0, -0.4];

/** A stump beside the fire, with a cup stood on it. */
const setBeside = (piece: Piece): void => {
  const stump = createForm();
  loft(
    stump,
    [0, 0.34].map((height) =>
      levelRing([STUMP[0], height, STUMP[2]], 0.21, 0.21, { sides: 7 })
    ),
    { end: TIMBER_PALE, side: (_ring, side) => vary(TRUNK, side * 0.3, 0.06) }
  );
  add(piece.solid, facingOut(stump));
  pot(piece.solid, [STUMP[0], 0.34, STUMP[2]], 0.1, CANVAS, [
    [0, 0.5],
    [0.5, 1.15],
    [0.62, 1.2],
  ]);
};

const lightFire = (site: Site): void => {
  const piece = createPiece();
  layFire(piece);
  hangPot(piece);
  setBeside(piece);
  setDown(site, piece, onGround(site, HEARTH_AT), 0);
};

/**
 * Bigfish's bowl, from its foot up to the rim, over it and down inside:
 * [height, reach] in metres. It is enamel, as a camp's bowls are: cream,
 * with a painted rim.
 */
const BOWL: readonly (readonly [number, number])[] = [
  [0, 0.115],
  [0.02, 0.135],
  [0.085, 0.22],
  [0.118, 0.245],
  [0.132, 0.245],
  [0.132, 0.215],
  [0.095, 0.19],
];

/** Which of the bands between those rings are the painted rim. */
const BOWL_RIM_FROM = 3;
const BOWL_SIDES = 9;

/** How many berries are heaped in the bowl, and how big one is. */
const HEAPED = 19;
const BERRY_SIZE = 0.043;

/**
 * Where each berry lies in the bowl. They are laid in rings, the outer ones
 * low and against the rim and the inner ones on top of them, which is how a
 * heap of anything round settles.
 */
const heapedAt = (berry: number): Vec => {
  const roll = (turn: number): number => hashUnit(berry + 611, turn);

  if (berry < 10) {
    const round = ((berry + roll(1) * 0.5) / 10) * TAU;

    return [Math.cos(round) * 0.142, 0.118, Math.sin(round) * 0.142];
  }

  if (berry < 16) {
    const round = ((berry + roll(1) * 0.5) / 6) * TAU;

    return [Math.cos(round) * 0.078, 0.158, Math.sin(round) * 0.078];
  }

  const round = ((berry + roll(1) * 0.5) / 3) * TAU;

  return [Math.cos(round) * 0.022, 0.19, Math.sin(round) * 0.022];
};

/** One berry: a little lump with broad facets, each a shade of its own. */
const berryAt = (into: Form, at: Vec, seed: number): void => {
  const colour = seed % 3 === 0 ? BERRY_DARK : BERRY;
  const size = BERRY_SIZE * (0.86 + hashUnit(seed, 71) * 0.3);

  blob(into, at, {
    colour: (roll) => vary(colour, roll, 0.09),
    radius: [size, size * 0.92, size],
    roughness: 0.1,
    seed: seed + 640,
  });
};

/**
 * The bowl Bigfish eats from, heaped with berries, set down where Bigfish's
 * nose comes to. A sprig of leaves lies on the heap and two berries have
 * rolled off it.
 */
const setBowl = (site: Site): void => {
  const piece = createPiece();
  const bowl = createForm();

  loft(
    bowl,
    BOWL.map(([height, reach]) =>
      levelRing([0, height, 0], reach, reach, { sides: BOWL_SIDES })
    ),
    {
      end: shade(CANVAS, 0.72),
      side: (ring, side) =>
        vary(
          ring >= BOWL_RIM_FROM && ring < BOWL_RIM_FROM + 2
            ? BOAT_BLUE
            : CANVAS,
          hashUnit(ring + 1, side),
          0.04
        ),
      start: shade(CANVAS, 0.6),
    }
  );
  add(piece.solid, facingOut(bowl));

  for (let berry = 0; berry < HEAPED; berry += 1) {
    berryAt(piece.solid, heapedAt(berry), berry);
  }

  // The two that rolled off, on the ground on the side away from Bigfish.
  berryAt(piece.solid, [0.31, BERRY_SIZE * 0.8, 0.12], 31);
  berryAt(piece.solid, [0.27, BERRY_SIZE * 0.8, -0.2], 33);

  // A sprig: two leaves that meet at a stalk, laid on top of the heap.
  for (const [turn, colour] of [
    [0.5, LEAF],
    [1.5, LEAF_DARK],
  ] as const) {
    const out: Vec = [Math.cos(turn) * 0.13, 0.205, Math.sin(turn) * 0.13];
    const side: Vec = [-Math.sin(turn) * 0.04, 0, Math.cos(turn) * 0.04];
    const stalk: Vec = [0.03, 0.225, 0.02];

    const near: Vec = [out[0] * 0.5 + side[0], 0.235, out[2] * 0.5 + side[2]];
    const far: Vec = [out[0] * 0.5 - side[0], 0.215, out[2] * 0.5 - side[2]];

    // Each half is laid both ways up, as a leaf is seen from either side.
    triangle(piece.solid, stalk, near, out, colour);
    triangle(piece.solid, stalk, out, near, colour);
    triangle(piece.solid, stalk, out, far, shade(colour, 0.86));
    triangle(piece.solid, stalk, far, out, shade(colour, 0.86));
  }

  // With nowhere to eat from, it is as if Bigfish ate from where the bowl is,
  // and the bowl is not turned at all.
  const eatenFrom = SPOTS.eat?.at ?? BOWL_AT;

  // Turned so that what rolled off lies beyond the bowl from Bigfish. A turn
  // about the upright takes east round towards the north.
  const turn = Math.atan2(eatenFrom.y - BOWL_AT.y, BOWL_AT.x - eatenFrom.x);

  setDown(site, piece, onGround(site, BOWL_AT), turn);
};

/** Plants the Leafy Patch, and lights the fire in it. */
export const tendPatch = (site: Site): void => {
  growLeaves(site);
  growBushes(site);
  growCrops(site);
  lightFire(site);
  setBowl(site);
};

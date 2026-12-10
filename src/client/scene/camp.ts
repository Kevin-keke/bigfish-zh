import { Vector3 } from "three";

import { hashUnit } from "../../world/random.ts";
import { hung } from "./growth.ts";
import { METRES_PER_UNIT } from "./island.ts";
import { add, beam, blob, box, createForm, placedAt, triangle } from "./kit.ts";
import type { Form, Vec } from "./kit.ts";
import { TARP } from "./layout.ts";
import { mix } from "./maths.ts";
import {
  BOAT_BLUE,
  CABBAGE,
  CANVAS,
  GOURD,
  GOURD_PALE,
  LEAF,
  STRAW,
  TERRACOTTA,
  TERRACOTTA_DARK,
  TIMBER,
  TIMBER_DARK,
  TIMBER_PALE,
  shade,
  vary,
} from "./palette.ts";
import type { Rgb } from "./palette.ts";
import { lantern, leafy, pot } from "./props.ts";
import { createPiece, onGround, setDown, turnOf } from "./site.ts";
import type { Piece, Site } from "./site.ts";

/**
 * Bigfish's camp in the Hollow: a tarp pitched over the bed, high at the front
 * and low at the back, and what Bigfish keeps under it. It is built about the
 * tarp's own middle, with its high front towards -z, so the bed is a little
 * behind the middle and off to one side, and the mat is in front of the bed.
 */

const HALF_WIDTH = (TARP.width * METRES_PER_UNIT) / 2;
const HALF_DEPTH = (TARP.depth * METRES_PER_UNIT) / 2;

/** How high the tarp is held at its front and at its back, in metres. */
const FRONT_HIGH = 2;
const BACK_HIGH = 1.2;

/** How many panels the tarp is cut into each way, and how far it sags. */
const PANELS = 3;
const SAG = 0.16;

/** How far the loosest of the cloth moves in a full breeze, in metres. */
const LOOSE = 0.09;

/** How far in from the tarp's corners its poles stand. */
const INSET = 0.05;

/** How far a point of the tarp is from its corners, from 0 to 1. */
const slack = (across: number, back: number): number =>
  (Math.sin(across * Math.PI) + Math.sin(back * Math.PI)) / 2;

/**
 * A point of the tarp. `across` and `back` each run from 0 to 1 over it:
 * across from one side to the other, and back from its front edge.
 */
const clothAt = (across: number, back: number): Vec => [
  mix(-HALF_WIDTH, HALF_WIDTH, across),
  mix(FRONT_HIGH, BACK_HIGH, back) - SAG * slack(across, back),
  mix(-HALF_DEPTH, HALF_DEPTH, back),
];

/** How much darker cloth is seen from underneath. */
const UNDERSIDE = 0.76;

/** A four-cornered piece of cloth, given the way round that faces up. */
const panel = (
  cloth: Form,
  [a, b, c, d]: readonly [Vec, Vec, Vec, Vec],
  colour: Rgb
): void => {
  triangle(cloth, a, b, c, colour);
  triangle(cloth, a, c, d, colour);
  triangle(cloth, a, c, b, shade(colour, UNDERSIDE));
  triangle(cloth, a, d, c, shade(colour, UNDERSIDE));
};

/** The tarp itself, as cloth. */
const tarpCloth = (): Form => {
  const cloth = createForm();

  for (let column = 0; column < PANELS; column += 1) {
    for (let row = 0; row < PANELS; row += 1) {
      const left = column / PANELS;
      const right = (column + 1) / PANELS;
      const front = row / PANELS;
      const back = (row + 1) / PANELS;

      panel(
        cloth,
        [
          clothAt(left, front),
          clothAt(left, back),
          clothAt(right, back),
          clothAt(right, front),
        ],
        vary(STRAW, hashUnit(column + 60, row), 0.035)
      );
    }
  }

  return cloth;
};

/** The colours of the pennants along the tarp's front edge, in turn. */
const PENNANTS: readonly Rgb[] = [
  TERRACOTTA,
  CANVAS,
  BOAT_BLUE,
  GOURD_PALE,
  CANVAS,
  TERRACOTTA,
  BOAT_BLUE,
];

/** How wide a pennant is, and how far it hangs. */
const PENNANT_WIDE = 0.2;
const PENNANT_LONG = 0.24;

/** A row of pennants, hung along the tarp's front edge. */
const pennants = (): Form => {
  const cloth = createForm();

  for (const [index, colour] of PENNANTS.entries()) {
    const across = (index + 1) / (PENNANTS.length + 1);
    const [x, y, z] = clothAt(across, 0);
    const half = PENNANT_WIDE / 2;
    const left: Vec = [x - half, y, z - 0.01];
    const right: Vec = [x + half, y, z - 0.01];
    const tip: Vec = [x, y - PENNANT_LONG, z - 0.01];

    // Seen from out in front, and from under the tarp.
    triangle(cloth, right, left, tip, colour);
    triangle(cloth, left, right, tip, shade(colour, UNDERSIDE));
  }

  return cloth;
};

/** What the guy ropes are twisted from. */
const ROPE = shade(STRAW, 0.86);

/** How far out from its pole a guy rope is pegged, along and across. */
const ROPE_ALONG = 1.05;
const ROPE_ACROSS = 0.22;

/** The poles at the tarp's corners, each with a rope to a peg. */
const poles = (piece: Piece): void => {
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const x = side * (HALF_WIDTH - INSET);
      const z = end * (HALF_DEPTH - INSET);
      const high = end < 0 ? FRONT_HIGH : BACK_HIGH;
      const top: Vec = [x, high + 0.02, z];
      beam(piece.solid, [x, -0.3, z], top, [0.075, 0.055], TIMBER_PALE);
      box(piece.solid, [x, high, z], [0.07, 0.09, 0.07], TIMBER_DARK);

      const peg: Vec = [x + side * ROPE_ACROSS, 0, z + end * ROPE_ALONG];
      beam(piece.solid, top, [peg[0], 0.06, peg[2]], 0.011, ROPE, 3);
      beam(
        piece.solid,
        [peg[0] - side * 0.02, -0.12, peg[2] - end * 0.05],
        [peg[0] + side * 0.02, 0.16, peg[2] + end * 0.06],
        [0.05, 0.035],
        TIMBER_DARK
      );
    }
  }
};

/** Where the mat lies, in front of the bed, and how big it is. */
const MAT: Vec = [-0.3, 0, -1.25];
const MAT_STRIPES = 7;
const MAT_STRIPE = 0.25;
const MAT_DEPTH = 0.95;

/** A woven mat on the ground, in stripes. Bigfish sits on it. */
const mat = (piece: Piece): void => {
  for (let stripe = 0; stripe < MAT_STRIPES; stripe += 1) {
    const middle = (MAT_STRIPES - 1) / 2;
    const edge = stripe === 0 || stripe === MAT_STRIPES - 1;
    const colour = stripe % 2 === 0 ? TERRACOTTA : CANVAS;

    box(
      piece.solid,
      [MAT[0] + (stripe - middle) * MAT_STRIPE, 0, MAT[2]],
      [MAT_STRIPE, 0.025, MAT_DEPTH],
      edge ? TERRACOTTA_DARK : colour
    );
  }
};

/** A crate beside the bed, with a mug and two books on it. */
const bedside = (piece: Piece): void => {
  const top = 0.36;
  box(
    piece.solid,
    [1.22, 0, 0.72],
    [0.52, top, 0.5],
    { side: shade(TIMBER_PALE, 0.9), top: TIMBER_PALE },
    0.14
  );
  pot(piece.solid, [1.09, top, 0.62], 0.07, CANVAS);
  box(piece.solid, [1.31, top, 0.8], [0.2, 0.045, 0.28], TERRACOTTA_DARK, 0.5);
  box(piece.solid, [1.3, top + 0.045, 0.8], [0.18, 0.04, 0.25], BOAT_BLUE, 0.2);
};

/** A trunk at the back, with blankets folded on its lid. */
const trunk = (piece: Piece): void => {
  const turn = -0.1;
  box(piece.solid, [1.3, 0, 1.58], [0.86, 0.32, 0.46], TIMBER, turn);
  box(
    piece.solid,
    [1.3, 0.32, 1.58],
    [0.9, 0.08, 0.5],
    { side: TIMBER_DARK, top: shade(TIMBER, 1.04) },
    turn
  );
  box(piece.solid, [1.24, 0.4, 1.58], [0.5, 0.09, 0.36], TERRACOTTA, turn);
  box(piece.solid, [1.24, 0.49, 1.58], [0.46, 0.07, 0.33], CANVAS, turn + 0.08);
};

/** What a basket is turned from: [height, radius] up from its foot. */
const BASKET: readonly (readonly [number, number])[] = [
  [0, 0.72],
  [0.5, 1],
  [0.92, 1.04],
  [1, 0.94],
];

/** A basket of things to eat, and a jar of water. */
const larder = (piece: Piece): void => {
  const at: Vec = [-1.72, 0, 1.6];
  const size = 0.27;
  pot(piece.solid, at, size, STRAW, BASKET);

  const heap: readonly (readonly [number, number, Rgb])[] = [
    [-0.08, -0.04, GOURD],
    [0.09, 0.03, CABBAGE],
    [-0.01, 0.1, GOURD_PALE],
  ];

  for (const [index, [x, z, colour]] of heap.entries()) {
    blob(piece.solid, [at[0] + x, size * 0.98, at[2] + z], {
      colour: () => colour,
      radius: [0.11, 0.09, 0.11],
      seed: index + 310,
    });
  }

  pot(piece.solid, [1.78, 0, -0.05], 0.2, TERRACOTTA);
};

/** A stump by the mat, with a plant in a pot on it. */
const STUMP: readonly (readonly [number, number])[] = [
  [0, 1.08],
  [0.2, 1],
  [1, 0.96],
];

const stump = (piece: Piece): void => {
  const at: Vec = [1.42, 0, -1.3];
  pot(piece.solid, at, 0.24, TIMBER, STUMP);
  pot(piece.solid, [at[0], 0.24, at[2]], 0.11, TERRACOTTA);
  leafy(piece.solid, [at[0], 0.24 + 0.11, at[2]], 0.34, 77, LEAF);
};

/** The lantern, on an arm from the pole at the front that the bed is by. */
const light = (piece: Piece): void => {
  const x = HALF_WIDTH - INSET;
  const z = -HALF_DEPTH + INSET;
  const high = FRONT_HIGH - 0.24;
  beam(piece.solid, [x, high, z], [x - 0.46, high, z], 0.05, TIMBER_DARK);
  lantern(piece, [x - 0.4, high - 0.02, z]);
};

/** Pitches the camp. */
export const pitchCamp = (site: Site): void => {
  const piece = createPiece();
  poles(piece);
  mat(piece);
  bedside(piece);
  trunk(piece);
  larder(piece);
  stump(piece);
  light(piece);

  const [x, y, z] = onGround(site, TARP.at);
  const turn = turnOf(TARP);
  setDown(site, piece, [x, y, z], turn);

  // The cloth moves in the wind, and is held fast where it is tied.
  const placed = placedAt(x, y, z, turn);
  const local = placed.clone().invert();
  const corner = new Vector3();

  const tarp = createForm();
  add(tarp, tarpCloth(), placed);
  hung(site.growing, tarp, (px, py, pz) => {
    corner.set(px, py, pz).applyMatrix4(local);

    return (
      LOOSE *
      slack(
        (corner.x + HALF_WIDTH) / (HALF_WIDTH * 2),
        (corner.z + HALF_DEPTH) / (HALF_DEPTH * 2)
      )
    );
  });

  const flags = createForm();
  add(flags, pennants(), placed);
  hung(site.growing, flags, (px, py, pz) => {
    corner.set(px, py, pz).applyMatrix4(local);
    const [, hem] = clothAt((corner.x + HALF_WIDTH) / (HALF_WIDTH * 2), 0);

    return Math.max(0, hem - corner.y) * 0.5;
  });
};

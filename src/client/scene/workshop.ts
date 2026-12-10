import { METRES_PER_UNIT } from "./island.ts";
import { beam, box } from "./kit.ts";
import { SHED } from "./layout.ts";
import {
  CANVAS,
  OLIVE_PALE,
  PLASTER,
  PLASTER_SHADE,
  STONE_FACE,
  STONE_PALE,
  TERRACOTTA,
  TERRACOTTA_DARK,
  TIMBER,
  TIMBER_DARK,
  TIMBER_PALE,
  shade,
} from "./palette.ts";
import { lantern, pot, table, tiledRoof } from "./props.ts";
import { createPiece, onGround, setDown, turnOf } from "./site.ts";
import type { Piece, Site } from "./site.ts";

/**
 * The workshop at the Shed: a tiled roof on timber posts, open at the front,
 * with a bench to make things at and shelves of pots. It is built about its
 * own middle, with its open front towards -z.
 */

const HALF_WIDTH = (SHED.width * METRES_PER_UNIT) / 2;
const HALF_DEPTH = (SHED.depth * METRES_PER_UNIT) / 2;
const EAVES = 2.2;
const RIDGE = 3.15;
const POST = 0.2;

/** How low the bench is: Bigfish is not tall. And where it stands. */
const BENCH_HEIGHT = 0.5;
const BENCH_X = 1.3;
const BENCH_Z = -0.4;

const frame = (piece: Piece): void => {
  const x = HALF_WIDTH - POST / 2;
  const z = HALF_DEPTH - POST / 2;

  for (const [px, pz] of [
    [-x, -z],
    [x, -z],
    [-x, z],
    [x, z],
    [-1.7, -z],
  ] as const) {
    box(piece.solid, [px, 0, pz], [POST, EAVES, POST], TIMBER);
  }

  for (const side of [-1, 1]) {
    beam(
      piece.solid,
      [-HALF_WIDTH - 0.2, EAVES, side * z],
      [HALF_WIDTH + 0.2, EAVES, side * z],
      0.2,
      TIMBER_DARK
    );
  }

  for (const across of [-x, 0, x]) {
    beam(piece.solid, [across, EAVES, -z], [across, EAVES, z], 0.16, TIMBER);
    beam(
      piece.solid,
      [across, EAVES, 0],
      [across, RIDGE - 0.12, 0],
      0.14,
      TIMBER
    );
  }
};

const walls = (piece: Piece): void => {
  // The floor, flush with the ground so that nothing trips on it.
  box(
    piece.solid,
    [0, -0.5, 0],
    [HALF_WIDTH * 2 + 0.5, 0.53, HALF_DEPTH * 2 + 0.5],
    {
      side: STONE_FACE,
      top: STONE_PALE,
    }
  );
  box(
    piece.solid,
    [0, 0, HALF_DEPTH - 0.08],
    [HALF_WIDTH * 2 - 0.3, EAVES, 0.14],
    { side: PLASTER, top: PLASTER_SHADE }
  );
  box(
    piece.solid,
    [HALF_WIDTH - 0.08, 0, 0.5],
    [0.14, EAVES, HALF_DEPTH * 2 - 1.3],
    { side: PLASTER, top: PLASTER_SHADE }
  );
};

/** A row of pots along a shelf. */
const pots = (piece: Piece, y: number, row: number): void => {
  const colours = [TERRACOTTA, CANVAS, TERRACOTTA_DARK, OLIVE_PALE, PLASTER];

  for (let index = 0; index < 4; index += 1) {
    pot(
      piece.solid,
      [1.36 + index * 0.4, y, HALF_DEPTH - 0.42],
      0.1 + ((index + row) % 3) * 0.022,
      colours[(index * 2 + row) % colours.length] ?? TERRACOTTA
    );
  }
};

const fittings = (piece: Piece): void => {
  // The bench, with something half made on it.
  table(piece.solid, [BENCH_X, 0, BENCH_Z], [0.9, BENCH_HEIGHT, 1.7], TIMBER);
  pot(piece.solid, [BENCH_X + 0.1, BENCH_HEIGHT, BENCH_Z + 0.5], 0.13, CANVAS);
  box(
    piece.solid,
    [BENCH_X + 0.15, BENCH_HEIGHT, BENCH_Z - 0.45],
    [0.34, 0.16, 0.24],
    TIMBER_PALE,
    0.3
  );
  beam(
    piece.solid,
    [BENCH_X - 0.3, BENCH_HEIGHT + 0.03, BENCH_Z - 0.1],
    [BENCH_X - 0.2, BENCH_HEIGHT + 0.03, BENCH_Z + 0.3],
    0.05,
    TIMBER_DARK
  );

  // Shelves of pots against the back wall.
  for (const across of [1.14, 2.76]) {
    box(
      piece.solid,
      [across, 0, HALF_DEPTH - 0.42],
      [0.08, 1.72, 0.42],
      TIMBER
    );
  }

  for (const [row, y] of [0.34, 0.94, 1.54].entries()) {
    box(
      piece.solid,
      [1.95, y, HALF_DEPTH - 0.42],
      [1.7, 0.06, 0.44],
      shade(TIMBER, 1.04)
    );
    pots(piece, y + 0.06, row);
  }

  // A big jar by the front, and crates in the corner.
  pot(piece.solid, [2.45, 0, -1.35], 0.36, TERRACOTTA);
  box(piece.solid, [-2.4, 0, 1.2], [0.7, 0.6, 0.7], TIMBER_PALE, 0.1);
  box(
    piece.solid,
    [-2.36, 0.6, 1.24],
    [0.5, 0.42, 0.5],
    shade(TIMBER_PALE, 0.94),
    -0.3
  );
  box(
    piece.solid,
    [-1.6, 0, 1.5],
    [0.5, 0.44, 0.5],
    shade(TIMBER_PALE, 0.9),
    0.5
  );

  lantern(piece, [-0.9, EAVES - 0.1, -HALF_DEPTH + POST / 2], 1.15);
};

export const buildWorkshop = (site: Site): void => {
  const piece = createPiece();
  frame(piece);
  walls(piece);
  fittings(piece);
  tiledRoof(piece.solid, {
    depth: HALF_DEPTH * 2 + 1.3,
    eaves: EAVES + 0.08,
    ridge: RIDGE,
    width: HALF_WIDTH * 2 + 1,
  });
  setDown(site, piece, onGround(site, SHED.at), turnOf(SHED));
};

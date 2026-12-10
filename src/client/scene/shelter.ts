import { METRES_PER_UNIT } from "./island.ts";
import { add, beam, box, placedAt } from "./kit.ts";
import { SHELTER } from "./layout.ts";
import { STONE_FACE, STONE_PALE, TIMBER, TIMBER_DARK } from "./palette.ts";
import { tiledRoof } from "./props.ts";
import { createPiece, onGround, setDown, turnOf } from "./site.ts";
import type { Piece, Site } from "./site.ts";
import { benchForm } from "./things.ts";

/**
 * The shelter at the Lookout: a tiled roof on four posts, with a bench
 * under it. It is open all round, so that Bigfish can be seen in it from any
 * side, and walks in at its end. It is built about its own middle, with the
 * way the bench looks towards -z.
 */

const HALF_WIDTH = (SHELTER.width * METRES_PER_UNIT) / 2;
const HALF_DEPTH = (SHELTER.depth * METRES_PER_UNIT) / 2;

/** How high its posts and its ridge are: Bigfish is not tall. */
const EAVES = 1.55;
const RIDGE = 2.08;

/** How far the roof comes out past the posts, and how low its edge is. */
const OVERHANG = 0.45;
const ROOF_EDGE = 1.45;

const POST = 0.11;

/** How far down the floor and the posts go on, where the hill falls away. */
const FOOTING = 1.4;

const frame = (piece: Piece): void => {
  const x = HALF_WIDTH - POST / 2;
  const z = HALF_DEPTH - POST / 2;

  for (const side of [-x, x]) {
    for (const end of [-z, z]) {
      box(
        piece.solid,
        [side, -FOOTING, end],
        [POST, FOOTING + EAVES, POST],
        TIMBER
      );
    }

    // A tie from front to back at each end, and a rafter up from each post.
    beam(piece.solid, [side, EAVES, -z], [side, EAVES, z], 0.1, TIMBER);

    for (const end of [-z, z]) {
      beam(
        piece.solid,
        [side, EAVES + 0.04, end],
        [side, RIDGE - 0.14, 0],
        0.08,
        TIMBER
      );
    }
  }

  for (const end of [-z, z]) {
    beam(piece.solid, [-x, EAVES, end], [x, EAVES, end], 0.1, TIMBER_DARK);
  }
};

const floor = (piece: Piece): void => {
  // Flags on a footing of stone: flush with the hill on its high side, and
  // a step up from it on the low one.
  box(
    piece.solid,
    [0, -FOOTING, 0],
    [HALF_WIDTH * 2 + 0.3, FOOTING, HALF_DEPTH * 2 + 0.3],
    { side: STONE_FACE, top: STONE_PALE }
  );
};

/** How far back from the middle the bench stands, in metres. */
export const BENCH_BACK = 0.52;

/** Raises the shelter. */
export const raiseShelter = (site: Site): void => {
  const piece = createPiece();
  floor(piece);
  frame(piece);
  // A bench is built facing +z, and this one looks out of the front.
  add(piece.solid, benchForm(), placedAt(0, 0, BENCH_BACK, Math.PI));
  tiledRoof(piece.solid, {
    depth: (HALF_DEPTH + OVERHANG) * 2,
    eaves: ROOF_EDGE,
    ridge: RIDGE,
    width: HALF_WIDTH * 2 + 0.6,
  });

  // It is set down on its floor, which is where Bigfish stands in it.
  const [x, , z] = onGround(site, SHELTER.at);
  setDown(site, piece, [x, site.ground.standingAt(x, z), z], turnOf(SHELTER));
};

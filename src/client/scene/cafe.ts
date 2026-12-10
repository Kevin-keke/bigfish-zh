import { setComputer } from "./computer.ts";
import { METRES_PER_UNIT } from "./island.ts";
import { beam, box, disc, quad, triangle } from "./kit.ts";
import type { Vec } from "./kit.ts";
import { CAFE, CAFE_SHADE, CAFE_TABLE } from "./layout.ts";
import { TAU } from "./maths.ts";
import {
  BERRY,
  BOAT_BLUE,
  CANVAS,
  CUSHION,
  CUSHION_UNDER,
  INDOORS,
  IRON,
  LAMP_GLASS,
  LEAF_DARK,
  PAPER,
  PLASTER,
  PLASTER_SHADE,
  POWER_LIGHT,
  STEEL,
  STONE_FACE,
  STONE_PALE,
  STRAW,
  TERRACOTTA,
  TIMBER,
  TIMBER_DARK,
  TIMBER_PALE,
  shade,
} from "./palette.ts";
import { leafy, pot, table, tiledRoof, tiledSlope } from "./props.ts";
import { createPiece, onGround, setDown, turnOf } from "./site.ts";
import type { Piece, Site } from "./site.ts";

/**
 * The Cafe: a plastered building with a tiled roof and a hatch to serve
 * from, with the radio, the coffee machine and a cake on its counter. A
 * table and two stools stand out the front under a parasol, with a
 * chalkboard on the wall behind them. A sign with a cup on it hangs by the
 * door, and the old computer lives in a lean-to at the side. It is built about its own middle, with its front towards -z and
 * +x to the right of someone inside looking out.
 */

const HALF_WIDTH = (CAFE.width * METRES_PER_UNIT) / 2;
const HALF_DEPTH = (CAFE.depth * METRES_PER_UNIT) / 2;
const EAVES = 2.5;
const RIDGE = 3.7;
const FRONT = -HALF_DEPTH;

/** How far along the front the hatch and the door are. */
const HATCH_AT = -2;
const DOOR_AT = 1.9;

/** How high the counter is: low enough for Bigfish to see the radio. */
const COUNTER = 0.74;

const shell = (piece: Piece): void => {
  box(
    piece.solid,
    [0, -0.5, 0],
    [HALF_WIDTH * 2 + 0.3, 0.85, HALF_DEPTH * 2 + 0.3],
    {
      side: STONE_FACE,
      top: STONE_PALE,
    }
  );
  box(piece.solid, [0, 0.3, 0], [HALF_WIDTH * 2, EAVES - 0.3, HALF_DEPTH * 2], {
    side: PLASTER,
    top: PLASTER_SHADE,
  });

  // The gable at each end, between the walls and the roof.
  for (const side of [-1, 1]) {
    const x = side * HALF_WIDTH;

    const corners: readonly [Vec, Vec, Vec] = [
      [x, EAVES, -HALF_DEPTH],
      [x, EAVES, HALF_DEPTH],
      [x, RIDGE - 0.1, 0],
    ];

    triangle(piece.solid, corners[0], corners[1], corners[2], PLASTER);
    triangle(piece.solid, corners[0], corners[2], corners[1], PLASTER);
  }

  tiledRoof(piece.solid, {
    depth: HALF_DEPTH * 2 + 1.2,
    eaves: EAVES - 0.12,
    ridge: RIDGE,
    width: HALF_WIDTH * 2 + 0.8,
  });
};

/** How many stripes the awning has, and how wide it is. */
const STRIPES = 8;
const AWNING_WIDTH = 3.2;

const awning = (piece: Piece): void => {
  const stripe = AWNING_WIDTH / STRIPES;

  for (let index = 0; index < STRIPES; index += 1) {
    const left = HATCH_AT - AWNING_WIDTH / 2 + index * stripe;
    const colour = index % 2 === 0 ? TERRACOTTA : CANVAS;

    const corners: readonly [Vec, Vec, Vec, Vec] = [
      [left, 2.2, FRONT],
      [left + stripe, 2.2, FRONT],
      [left + stripe, 1.78, FRONT - 1.3],
      [left, 1.78, FRONT - 1.3],
    ];

    quad(piece.solid, corners, colour);
    quad(
      piece.solid,
      [corners[3], corners[2], corners[1], corners[0]],
      shade(colour, 0.86)
    );
    // The scalloped edge that hangs down at the front.
    quad(
      piece.solid,
      [
        [left, 1.78, FRONT - 1.3],
        [left + stripe, 1.78, FRONT - 1.3],
        [left + stripe, 1.62, FRONT - 1.3],
        [left, 1.62, FRONT - 1.3],
      ],
      shade(colour, 0.94)
    );
    quad(
      piece.solid,
      [
        [left, 1.62, FRONT - 1.3],
        [left + stripe, 1.62, FRONT - 1.3],
        [left + stripe, 1.78, FRONT - 1.3],
        [left, 1.78, FRONT - 1.3],
      ],
      shade(colour, 0.8)
    );
  }

  for (const side of [-1, 1]) {
    const x = HATCH_AT + (side * AWNING_WIDTH) / 2;
    beam(
      piece.solid,
      [x, 1.5, FRONT],
      [x, 1.78, FRONT - 1.3],
      0.05,
      TIMBER_DARK
    );
  }
};

const radio = (piece: Piece): void => {
  const y = COUNTER + 0.07;
  const z = FRONT - 0.34;
  box(piece.solid, [HATCH_AT, y, z], [0.56, 0.34, 0.22], {
    side: TERRACOTTA,
    top: shade(TERRACOTTA, 1.08),
  });
  // Its speaker, its dial and its two knobs, on the face that looks out.
  box(
    piece.solid,
    [HATCH_AT - 0.1, y + 0.06, z - 0.115],
    [0.28, 0.22, 0.02],
    CANVAS
  );
  box(
    piece.solid,
    [HATCH_AT + 0.17, y + 0.17, z - 0.115],
    [0.14, 0.1, 0.02],
    PAPER
  );

  for (const knob of [0.12, 0.22]) {
    box(
      piece.solid,
      [HATCH_AT + knob, y + 0.05, z - 0.12],
      [0.05, 0.05, 0.03],
      INDOORS
    );
  }

  // A handle, and an aerial pulled all the way out.
  beam(
    piece.solid,
    [HATCH_AT - 0.2, y + 0.38, z],
    [HATCH_AT + 0.2, y + 0.38, z],
    0.03,
    INDOORS
  );

  for (const side of [-0.2, 0.2]) {
    beam(
      piece.solid,
      [HATCH_AT + side, y + 0.33, z],
      [HATCH_AT + side, y + 0.38, z],
      0.03,
      INDOORS
    );
  }

  beam(
    piece.solid,
    [HATCH_AT + 0.24, y + 0.34, z + 0.06],
    [HATCH_AT + 0.5, y + 0.95, z + 0.06],
    0.016,
    TIMBER_DARK
  );
};

/** Where things stand on the counter, and how high its top is. */
const COUNTER_TOP = COUNTER + 0.07;
const MACHINE_AT = HATCH_AT + 0.86;
const CAKE_AT = HATCH_AT - 0.86;

/** A small cup, such as coffee comes in. */
const cup = (piece: Piece, at: Vec, size = 0.045): void => {
  pot(piece.solid, at, size, CANVAS, [
    [0, 0.6],
    [1.1, 1],
  ]);
};

/** The coffee machine, with its face to the hatch. */
const coffeeMachine = (piece: Piece): void => {
  const z = FRONT - 0.28;
  const face = z - 0.15;
  box(piece.solid, [MACHINE_AT, COUNTER_TOP, z], [0.5, 0.36, 0.3], {
    side: STEEL,
    top: shade(STEEL, 1.06),
  });
  // The tray that catches the drips, and the dark of the face above it.
  box(piece.solid, [MACHINE_AT, COUNTER_TOP, face - 0.07], [0.46, 0.04, 0.14], {
    side: IRON,
    top: shade(IRON, 1.2),
  });
  box(
    piece.solid,
    [MACHINE_AT, COUNTER_TOP + 0.06, face - 0.005],
    [0.42, 0.14, 0.01],
    IRON
  );

  // Two heads the coffee comes out of, each with a handle, and a cup under one.
  for (const side of [-1, 1]) {
    const x = MACHINE_AT + side * 0.11;
    box(
      piece.solid,
      [x, COUNTER_TOP + 0.19, face - 0.04],
      [0.08, 0.05, 0.08],
      IRON
    );
    beam(
      piece.solid,
      [x, COUNTER_TOP + 0.2, face - 0.08],
      [x + side * 0.05, COUNTER_TOP + 0.17, face - 0.2],
      0.025,
      TIMBER_DARK
    );
  }

  cup(piece, [MACHINE_AT - 0.11, COUNTER_TOP + 0.04, face - 0.07], 0.035);

  // The wand for the milk, a light to say it is hot, and cups kept warm on top.
  beam(
    piece.solid,
    [MACHINE_AT + 0.22, COUNTER_TOP + 0.26, face],
    [MACHINE_AT + 0.27, COUNTER_TOP + 0.09, face - 0.1],
    0.016,
    shade(STEEL, 0.8)
  );
  box(
    piece.glass,
    [MACHINE_AT, COUNTER_TOP + 0.29, face - 0.004],
    [0.03, 0.03, 0.01],
    POWER_LIGHT
  );

  for (const across of [-0.15, 0, 0.15]) {
    cup(piece, [MACHINE_AT + across, COUNTER_TOP + 0.36, z + 0.02]);
  }
};

/** A cake on a stand. */
const cake = (piece: Piece): void => {
  const z = FRONT - 0.36;
  const plate = COUNTER_TOP + 0.13;
  disc(piece.solid, [CAKE_AT, COUNTER_TOP, z], [0.08, 0.02], {
    side: PAPER,
    top: PAPER,
  });
  box(piece.solid, [CAKE_AT, COUNTER_TOP, z], [0.03, 0.13, 0.03], PAPER);
  disc(piece.solid, [CAKE_AT, plate, z], [0.18, 0.015], {
    side: shade(PAPER, 0.92),
    top: PAPER,
  });
  disc(piece.solid, [CAKE_AT, plate + 0.015, z], [0.13, 0.1], {
    side: CANVAS,
    top: BERRY,
  });
};

const onCounter = (piece: Piece): void => {
  coffeeMachine(piece);
  cake(piece);
};

/** How far along the front the table stands, and how far out from it. */
const TABLE_AT = CAFE_TABLE.across * METRES_PER_UNIT;
const TABLE_OUT = CAFE_TABLE.out * METRES_PER_UNIT;

/** How high the table is, and a stool. */
const TABLE_HEIGHT = 0.5;
const SEAT_HEIGHT = 0.3;

/** How high the parasol's rim is, and its top, and how many panels it has. */
const PARASOL_RIM = 1.86;
const PARASOL_TOP = 2.22;
const PARASOL_PANELS = 8;

/** The parasol over the table, on a pole that comes up through its middle. */
const parasol = (piece: Piece, [x, z]: readonly [number, number]): void => {
  const reach = CAFE_SHADE * METRES_PER_UNIT;
  const top: Vec = [x, PARASOL_TOP, z];
  beam(
    piece.solid,
    [x, TABLE_HEIGHT, z],
    [x, PARASOL_TOP + 0.1, z],
    0.04,
    IRON
  );

  const rim = (index: number): Vec => {
    const round = ((index + 0.5) / PARASOL_PANELS) * TAU;

    return [
      x + Math.cos(round) * reach,
      PARASOL_RIM,
      z + Math.sin(round) * reach,
    ];
  };

  for (let panel = 0; panel < PARASOL_PANELS; panel += 1) {
    const colour = panel % 2 === 0 ? BOAT_BLUE : CANVAS;
    triangle(piece.solid, top, rim(panel + 1), rim(panel), colour);
    triangle(piece.solid, top, rim(panel), rim(panel + 1), shade(colour, 0.8));
  }
};

/** A stool: a round seat on three legs. */
const stool = (piece: Piece, [x, z]: readonly [number, number]): void => {
  disc(piece.solid, [x, SEAT_HEIGHT - 0.04, z], [0.17, 0.04], {
    side: shade(BOAT_BLUE, 0.85),
    top: BOAT_BLUE,
  });

  for (let leg = 0; leg < 3; leg += 1) {
    const round = (leg / 3) * TAU + 0.5;
    beam(
      piece.solid,
      [x + Math.cos(round) * 0.16, 0, z + Math.sin(round) * 0.16],
      [
        x + Math.cos(round) * 0.09,
        SEAT_HEIGHT - 0.04,
        z + Math.sin(round) * 0.09,
      ],
      0.03,
      IRON
    );
  }
};

/**
 * A table out the front with a coffee and a bun on it, a parasol over it
 * and two stools. The side of it nearest the hatch is left for Bigfish.
 */
const seating = (piece: Piece): void => {
  const z = FRONT - TABLE_OUT;

  for (const turn of [0, Math.PI / 2]) {
    box(piece.solid, [TABLE_AT, 0, z], [0.46, 0.03, 0.07], IRON, turn);
  }

  box(
    piece.solid,
    [TABLE_AT, 0.03, z],
    [0.06, TABLE_HEIGHT - 0.07, 0.06],
    IRON
  );
  disc(piece.solid, [TABLE_AT, TABLE_HEIGHT - 0.04, z], [0.36, 0.04], {
    side: shade(BOAT_BLUE, 0.85),
    top: BOAT_BLUE,
  });

  disc(piece.solid, [TABLE_AT - 0.12, TABLE_HEIGHT, z - 0.06], [0.08, 0.012], {
    side: PAPER,
    top: PAPER,
  });
  cup(piece, [TABLE_AT - 0.12, TABLE_HEIGHT + 0.012, z - 0.06]);
  disc(piece.solid, [TABLE_AT + 0.14, TABLE_HEIGHT, z + 0.08], [0.09, 0.012], {
    side: PAPER,
    top: PAPER,
  });
  box(
    piece.solid,
    [TABLE_AT + 0.14, TABLE_HEIGHT + 0.012, z + 0.08],
    [0.1, 0.045, 0.06],
    STRAW,
    0.6
  );

  stool(piece, [TABLE_AT + 0.64, z - 0.06]);
  stool(piece, [TABLE_AT + 0.14, z + 0.64]);
  parasol(piece, [TABLE_AT, z]);

  // A plant in a pot, on the far side of the door.
  pot(piece.solid, [SIGN_AT, 0, FRONT - 0.42], 0.2, TERRACOTTA, [
    [0, 0.7],
    [1.5, 1],
    [1.7, 1.1],
  ]);
  leafy(piece.solid, [SIGN_AT, 0.32, FRONT - 0.42], 0.56, 77, LEAF_DARK);
};

/** How far along the front the sign hangs: past the door. */
const SIGN_AT = 3.15;

/** What is chalked up on the board: how far down each line is, and how long. */
const CHALKED: readonly (readonly [number, number])[] = [
  [0.1, 0.36],
  [0.2, 0.5],
  [0.3, 0.28],
  [0.4, 0.42],
];

/** A cup drawn on one face of the hanging sign, `side` being which face. */
const cupOn = (piece: Piece, side: number): void => {
  const x = SIGN_AT + side * 0.024;
  const z = FRONT - 0.5;
  box(piece.solid, [x, 1.63, z], [0.008, 0.14, 0.2], CANVAS);
  box(piece.solid, [x, 1.66, z - 0.13], [0.008, 0.07, 0.05], CANVAS);
  box(piece.solid, [x, 1.59, z], [0.008, 0.02, 0.32], CANVAS);

  for (const along of [-0.05, 0.05]) {
    box(piece.solid, [x, 1.8, z + along], [0.008, 0.07, 0.025], CANVAS);
  }
};

/** The chalkboard over the table, and the sign that hangs by the door. */
const signs = (piece: Piece): void => {
  box(piece.solid, [TABLE_AT, 1.1, FRONT - 0.03], [0.86, 0.66, 0.05], TIMBER);
  box(
    piece.solid,
    [TABLE_AT, 1.16, FRONT - 0.04],
    [0.74, 0.54, 0.05],
    CUSHION_UNDER
  );

  for (const [down, long] of CHALKED) {
    box(
      piece.solid,
      [TABLE_AT - 0.3 + long / 2, 1.66 - down, FRONT - 0.068],
      [long, 0.03, 0.005],
      PAPER
    );
  }

  // The sign hangs from a bracket, and shows its cup both ways.
  beam(
    piece.solid,
    [SIGN_AT, 2.1, FRONT],
    [SIGN_AT, 2.1, FRONT - 0.85],
    0.05,
    TIMBER_DARK
  );

  for (const out of [0.3, 0.7]) {
    beam(
      piece.solid,
      [SIGN_AT, 2.1, FRONT - out],
      [SIGN_AT, 1.98, FRONT - out],
      0.016,
      IRON
    );
  }

  box(piece.solid, [SIGN_AT, 1.5, FRONT - 0.5], [0.04, 0.48, 0.56], {
    side: CUSHION,
    top: shade(CUSHION, 0.9),
  });
  cupOn(piece, -1);
  cupOn(piece, 1);
};

const front = (piece: Piece): void => {
  // The hatch: dark inside by day, and lit from inside after dark.
  box(
    piece.glass,
    [HATCH_AT, COUNTER + 0.1, FRONT - 0.01],
    [2.3, 1.05, 0.04],
    INDOORS
  );

  for (const side of [-1, 1]) {
    box(
      piece.solid,
      [HATCH_AT + side * 1.2, COUNTER, FRONT - 0.03],
      [0.1, 1.25, 0.08],
      TIMBER
    );
  }

  box(
    piece.solid,
    [HATCH_AT, COUNTER + 1.15, FRONT - 0.03],
    [2.5, 0.1, 0.08],
    TIMBER
  );
  box(piece.solid, [HATCH_AT, COUNTER, FRONT - 0.3], [2.7, 0.07, 0.62], {
    side: TIMBER_DARK,
    top: TIMBER_PALE,
  });

  for (const side of [-1, 1]) {
    beam(
      piece.solid,
      [HATCH_AT + side * 1.15, COUNTER - 0.5, FRONT],
      [HATCH_AT + side * 1.15, COUNTER, FRONT - 0.5],
      0.07,
      TIMBER_DARK
    );
  }

  awning(piece);
  radio(piece);

  // The door, and a lamp over it.
  box(piece.solid, [DOOR_AT, 0.3, FRONT - 0.03], [1.04, 1.94, 0.08], TIMBER);
  box(
    piece.solid,
    [DOOR_AT, 0.3, FRONT - 0.06],
    [0.84, 1.82, 0.06],
    TIMBER_DARK
  );
  box(piece.solid, [DOOR_AT, 0, FRONT - 0.45], [1.3, 0.3, 0.7], {
    side: STONE_FACE,
    top: STONE_PALE,
  });
  box(
    piece.solid,
    [DOOR_AT, 2.3, FRONT - 0.12],
    [0.22, 0.05, 0.24],
    TIMBER_DARK
  );
  box(
    piece.glass,
    [DOOR_AT, 2.14, FRONT - 0.14],
    [0.16, 0.16, 0.16],
    LAMP_GLASS
  );
  piece.lamps.push([DOOR_AT, 2.1, FRONT - 0.5]);

  // A window in the wall at each end.
  for (const side of [-1, 1]) {
    box(
      piece.glass,
      [side * (HALF_WIDTH + 0.01), 1.15, 0.9],
      [0.04, 0.8, 0.9],
      INDOORS
    );
    box(
      piece.solid,
      [side * (HALF_WIDTH + 0.02), 1.05, 0.9],
      [0.1, 0.1, 1.1],
      TIMBER
    );
  }

  onCounter(piece);
  seating(piece);
  signs(piece);
};

/** Where the lean-to's desk stands, out from the end wall. */
const DESK_AT = HALF_WIDTH + 1;
const DESK_HEIGHT = 0.45;

const leanTo = (piece: Piece): void => {
  const out = HALF_WIDTH + 3.3;
  tiledSlope(
    piece.solid,
    [
      [HALF_WIDTH, 2.34, -2.1],
      [HALF_WIDTH, 2.34, 0.9],
    ],
    [
      [out, 1.8, -2.1],
      [out, 1.8, 0.9],
    ]
  );
  // One post, at the back, so that nothing stands in front of Bigfish.
  box(piece.solid, [out - 0.2, 0, 0.8], [0.14, 1.78, 0.14], TIMBER);
  beam(
    piece.solid,
    [out - 0.2, 1.78, -2.1],
    [out - 0.2, 1.78, 0.9],
    0.12,
    TIMBER_DARK
  );

  for (const z of [-2.04, 0.84]) {
    beam(
      piece.solid,
      [HALF_WIDTH, 2.26, z],
      [out - 0.2, 1.8, z],
      0.12,
      TIMBER_DARK
    );
  }

  beam(
    piece.solid,
    [HALF_WIDTH, 1.2, -2.04],
    [HALF_WIDTH + 1.1, 2.06, -2.04],
    0.09,
    TIMBER_DARK
  );

  // The desk, and the old computer on it, its screen facing out.
  table(piece.solid, [DESK_AT, 0, -0.6], [0.92, DESK_HEIGHT, 1.3], TIMBER);
  setComputer(piece, [DESK_AT, DESK_HEIGHT, -0.6]);
  box(piece.solid, [DESK_AT - 0.1, 0, 0.45], [0.5, 0.4, 0.5], TIMBER_PALE, 0.2);
};

export const buildCafe = (site: Site): void => {
  const piece = createPiece();
  shell(piece);
  front(piece);
  leanTo(piece);
  setDown(site, piece, onGround(site, CAFE.at), turnOf(CAFE));
};

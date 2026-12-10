import { add, beam, box, createForm, facingOut, loft } from "./kit.ts";
import type { Form, Vec } from "./kit.ts";
import {
  BOAT_BLUE,
  INDOORS,
  PAPER,
  POPPY,
  TERRACOTTA,
  TIMBER,
  TIMBER_DARK,
  shade,
} from "./palette.ts";

/**
 * The letterbox at the Hollow, where everything a visitor leaves for Bigfish
 * goes: a tin box with a round top, on a post. With something in it the flag
 * is up, the door hangs open and letters show at its mouth. Empty, the flag
 * is down and the door is shut.
 *
 * It is built standing on the ground at nothing, with its mouth towards +z.
 */

/** How high the floor of the box is off the ground, in metres. */
const FLOOR = 0.6;

/** Half how wide the box is, how high its sides stand, and half its length. */
const HALF_WIDE = 0.17;
const SIDE = 0.15;
const HALF_LONG = 0.29;

/** How high the top of the box is off the ground. */
export const LETTERBOX_TOP = FLOOR + SIDE + HALF_WIDE;

/** How many letters show at the mouth, however many there are inside. */
export const LETTERS_SHOWN = 3;

/** The turns round the top of the box at which it has a corner. */
const ARCH = [0.75, 0.5, 0.25];

/** The box from one end: up one side, over the round top, down the other. */
const outline = (z: number): Vec[] => [
  [-HALF_WIDE, FLOOR, z],
  [-HALF_WIDE, FLOOR + SIDE, z],
  ...ARCH.map((turn): Vec => [
    HALF_WIDE * Math.cos(turn * Math.PI),
    FLOOR + SIDE + HALF_WIDE * Math.sin(turn * Math.PI),
    z,
  ]),
  [HALF_WIDE, FLOOR + SIDE, z],
  [HALF_WIDE, FLOOR, z],
];

/** Which of the box's faces is its floor: the last, which closes the outline. */
const UNDERSIDE = 6;

const DOOR = shade(BOAT_BLUE, 0.84);

/** The post, the board the box sits on, and the box. */
const stand = (into: Form, open: boolean): void => {
  box(into, [0, 0, 0], [0.09, FLOOR, 0.09], TIMBER);
  box(into, [0, FLOOR - 0.035, 0], [0.22, 0.035, 0.44], TIMBER_DARK);

  const tin = createForm();
  loft(tin, [outline(-HALF_LONG), outline(HALF_LONG)], {
    // With the door open, it is the dark inside that shows at the mouth.
    end: open ? INDOORS : DOOR,
    side: (_ring, side) =>
      side === UNDERSIDE
        ? shade(BOAT_BLUE, 0.62)
        : shade(BOAT_BLUE, 1 - Math.abs(side - 2.5) * 0.045),
    start: shade(BOAT_BLUE, 0.78),
  });
  add(into, facingOut(tin));

  if (open) {
    // The door is hinged along the floor, and hangs out flat in front.
    box(into, [0, FLOOR - 0.02, HALF_LONG + 0.12], [0.3, 0.02, 0.24], DOOR);

    return;
  }

  box(into, [0, FLOOR + SIDE + 0.03, HALF_LONG], [0.05, 0.05, 0.03], PAPER);
};

/** The flag on the side of the box: up, or lying along it. */
const flag = (into: Form, up: boolean): void => {
  const pivot: Vec = [HALF_WIDE + 0.016, FLOOR + SIDE * 0.6, 0.02];
  const [x, y, z] = pivot;
  const arm = shade(POPPY, 0.78);

  if (up) {
    beam(into, pivot, [x, y + 0.34, z], 0.024, arm);
    box(into, [x, y + 0.22, z + 0.075], [0.018, 0.12, 0.15], POPPY);

    return;
  }

  beam(into, pivot, [x, y, z + 0.26], 0.024, arm);
  box(into, [x, y - 0.05, z + 0.2], [0.018, 0.1, 0.12], POPPY);
};

/** Letters in their envelopes, lying in the mouth and sticking out of it. */
const letters = (into: Form, count: number): void => {
  for (let letter = 0; letter < count; letter += 1) {
    const x = (letter - 1) * 0.045;
    const y = FLOOR + 0.012 + letter * 0.038;
    const turn = (letter - 1) * 0.24;

    box(into, [x, y, HALF_LONG + 0.03], [0.2, 0.014, 0.34], PAPER, turn);
    box(
      into,
      [x + Math.sin(turn) * 0.1, y + 0.014, HALF_LONG + 0.03 + 0.1],
      [0.05, 0.008, 0.05],
      TERRACOTTA,
      turn
    );
  }
};

/** The letterbox, with so many things waiting in it. */
export const letterboxForm = (waiting: number): Form => {
  const form = createForm();
  const full = waiting > 0;

  stand(form, full);
  flag(form, full);
  letters(form, Math.min(waiting, LETTERS_SHOWN));

  return form;
};

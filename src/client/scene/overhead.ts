/**
 * Where to put something that hangs over Bigfish's head, such as a thought, so
 * that it stays on the page however near the edge Bigfish is.
 */

/** How close to the sides of the picture it may come, in pixels. */
const EDGE = 12;

/** How far in from its own corners its tail has to stay. */
const CORNER = 28;

export interface Hung {
  /** Where its bottom middle goes, in pixels from the picture's top left. */
  left: number;
  top: number;
  /** How far its tail is moved along it to keep pointing at Bigfish. */
  tail: number;
}

interface Hanging {
  /** Where the spot over Bigfish's head is, in pixels. */
  x: number;
  y: number;
  /** How big the thing hung there is, and how wide the picture. */
  width: number;
  height: number;
  across: number;
  /** How much of the top of the picture is taken up by other things. */
  taken: number;
}

const between = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), Math.max(low, high));

/**
 * Hangs it over the spot, moved along if it would run off a side, and down
 * if it would run under what is along the top.
 */
export const hang = ({ x, y, width, height, across, taken }: Hanging): Hung => {
  const half = width / 2;
  const left = between(x, half + EDGE, across - half - EDGE);
  const reach = Math.max(0, half - CORNER);

  return {
    left: Math.round(left),
    tail: Math.round(between(x - left, -reach, reach)),
    top: Math.round(Math.max(y, taken + height)),
  };
};

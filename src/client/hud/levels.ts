/**
 * How full a ring is drawn and what colour it is. A ring is green while all
 * is well, amber once the thing starts to weigh on Bigfish, and red when it is
 * pressing.
 */

export type Tone = "good" | "middling" | "low";

/** Below this a need starts to weigh on Bigfish, and below the other it presses. */
const WEIGHS_BELOW = 0.5;
const PRESSES_BELOW = 0.3;

const PERCENT = 100;

/** The colour for a level from 0 to 1. */
export const toneOf = (level: number): Tone => {
  if (level < PRESSES_BELOW) {
    return "low";
  }

  return level < WEIGHS_BELOW ? "middling" : "good";
};

/** A feeling, which runs from -1 to 1, as a level from 0 to 1. */
export const levelOf = (feeling: number): number =>
  Math.min(1, Math.max(0, (feeling + 1) / 2));

/** A level from 0 to 1 as a whole number of hundredths. */
export const percentOf = (level: number): number =>
  Math.round(Math.min(1, Math.max(0, level)) * PERCENT);
